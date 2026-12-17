// Mechanics for the /finish skill: agent guard, CI wait, squash merge, production version check.
// Usage: node scripts/finish.cjs --guard | <PR number>   [--dry-run] [--force <id>] [--sql-applied]
const fs = require('fs');
const crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');

const PROD = 'https://work-tracker-pro-kohl.vercel.app';
const CHECK = 'Gatekeeper, Build & E2E Tests';
const argv = process.argv.slice(2);
const dry = argv.includes('--dry-run');
const forceId = argv.includes('--force') ? argv[argv.indexOf('--force') + 1] : null;
const prNumber = argv.find((a, i) => /^\d+$/.test(a) && argv[i - 1] !== '--force');

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const git = (...args) => run('git', args);
const gh = (...args) => run('gh', args);
const ghJson = (...args) => JSON.parse(gh(...args));
const sleep = (sec) => new Promise((resolve) => setTimeout(resolve, sec * 1000));
const log = (step, text) => console.log(`[finish] ${step}: ${text}`);
class Stop extends Error {}
const stop = (step, text) => { throw new Stop(`[finish] СТОП ${step}: ${text}`); };

async function poll(step, minutes, probe) {
  const deadline = Date.now() + minutes * 60000;
  for (;;) {
    const { done, wait } = await probe();
    if (done) return done;
    if (dry || Date.now() > deadline) stop(step, `${wait}${dry ? ' (dry-run, без ожидания)' : ` (ждал ${minutes} мин)`}`);
    await sleep(15);
  }
}

function guard() {
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch === 'main' || branch === 'HEAD') stop('guard', `ветка ${branch}: нужна рабочая ветка (не main и не detached HEAD)`);
  const res = spawnSync(process.execPath, ['scripts/isolate.cjs', 'check-agents'], { encoding: 'utf8' });
  const output = `${res.stdout || ''}\n${res.stderr || ''}`;
  if (res.status === 0) return log('guard', 'чисто');
  const issues = [...output.matchAll(/^ {2}- (.+?)\r?$/gm)].map((m) => m[1]).sort();
  if (!issues.length) stop('guard', `check:agents упал без списка причин\n${output.trim().slice(-1500)}`);
  const idOf = (list) => crypto.createHash('sha1').update([branch, ...list].join('\n')).digest('hex').slice(0, 8);
  const file = git('rev-parse', '--git-path', 'finish-guard.json');
  const shown = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  let fresh = issues;
  if (forceId && forceId === idOf(shown)) {
    fresh = issues.filter((issue) => !shown.includes(issue));
    if (!fresh.length) return log('guard', `--force ${forceId}: все причины (${issues.length}) из показанного списка`);
  }
  if (!dry) fs.writeFileSync(file, JSON.stringify(issues));
  const lines = issues.map((issue) => `  - ${fresh.includes(issue) && forceId ? '[новая] ' : ''}${issue}`);
  stop('guard', `${lines.join('\n')}\nПокажи список пользователю. Только после OK: повторить с --force ${idOf(issues)}`);
}

async function waitChecks(step, sha) {
  await poll(step, 15, () => {
    const api = `repos/{owner}/{repo}/commits/${sha}`;
    const runs = ghJson('api', `${api}/check-runs?per_page=100`).check_runs;
    const statuses = ghJson('api', `${api}/status`).statuses;
    const all = [
      ...runs.map((r) => ({ name: r.name, url: r.html_url, state: r.status === 'completed' ? r.conclusion : 'pending' })),
      ...statuses.map((s) => ({ name: s.context, url: s.target_url, state: s.state })),
    ];
    const failed = all.filter((c) => !['success', 'skipped', 'neutral', 'pending'].includes(c.state));
    if (failed.length) stop(step, `чеки упали на ${sha}\n${failed.map((c) => `  - ${c.name}: ${c.state} ${c.url}`).join('\n')}`);
    const pending = all.filter((c) => c.state === 'pending').map((c) => c.name);
    if (pending.length) return { wait: `идут: ${pending.join(', ')}` };
    const main = all.find((c) => c.name === CHECK);
    if (!main) return { wait: `чека «${CHECK}» нет на ${sha}` };
    if (main.state !== 'success') stop(step, `чек «${CHECK}» на ${sha}: ${main.state}, нужен success ${main.url}`);
    return { done: true };
  });
  log(step, `зелёный на ${sha.slice(0, 7)}`);
}

async function merge(pr) {
  const sha = pr.headRefOid;
  if (pr.baseRefName !== 'main') stop('pr', `база ${pr.baseRefName}, а не main`);
  if (git('rev-parse', 'HEAD') !== sha) stop('pr', `HEAD не совпадает с головой PR ${sha.slice(0, 7)}: не запушено или чужая ветка`);
  if (git('status', '--porcelain')) stop('pr', 'есть незакоммиченные файлы');
  await waitChecks('ci', sha);
  git('fetch', '--quiet', 'origin', 'main');
  if (git('diff', '--no-renames', '--name-only', `origin/main...${sha}`, '--', 'supabase/')) {
    if (!argv.includes('--sql-applied')) stop('sql', 'PR трогает supabase/. Вливать только после слов пользователя «SQL применён»: --sql-applied');
    log('sql', 'supabase/ в диффе, передан --sql-applied');
  }
  const ahead = git('log', '--format=%s', `${sha}..origin/main`).split('\n').filter((s) => s && !s.includes('[skip actions]'));
  if (ahead.length) stop('main', `main ушёл вперёд, CI шёл без этих коммитов. Обнови ветку:\n${ahead.map((s) => `  - ${s}`).join('\n')}`);
  guard();
  if (dry) return log('merge', `dry-run: gh pr merge ${prNumber} --squash --match-head-commit ${sha}`);
  gh('pr', 'merge', prNumber, '--squash', '--match-head-commit', sha);
  log('merge', `PR ${pr.url} влит`);
}

async function verifyProd(oid) {
  await waitChecks('main-ci', oid);
  const version = await poll('bump', 10, () => {
    git('fetch', '--quiet', 'origin', 'main');
    const found = git('log', '--reverse', '--format=%s', `${oid}..origin/main`).match(/^chore\(release\): v(\d+\.\d+\.\d+)/m);
    return found ? { done: found[1] } : { wait: `в origin/main нет автобампа после ${oid.slice(0, 7)}` };
  });
  const text = async (path) => {
    const res = await fetch(PROD + path, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.text();
  };
  await poll('deploy', 10, async () => {
    try {
      const index = (await text('/')).match(/\/assets\/index-[\w-]+\.js/);
      const chunk = index && (await text(index[0])).match(/SettingsScreen-[\w-]+\.js/);
      const live = chunk && (await text(`/assets/${chunk[0]}`)).match(/"v","(\d+\.\d+\.\d+)"/);
      if (!live) return { wait: 'версия в бандле прода не найдена' };
      if (live[1].localeCompare(version, undefined, { numeric: true }) >= 0) return { done: live[1] };
      return { wait: `на проде ${live[1]}, жду ${version}` };
    } catch (err) {
      return { wait: `прод не ответил: ${err.message}` };
    }
  });
  log('deploy', `версия ${version} выкачена`);
}

async function main() {
  process.chdir(git('rev-parse', '--show-toplevel'));
  if (argv.includes('--guard')) return guard();
  if (!prNumber) stop('args', 'нужен номер PR или --guard');
  const view = () => ghJson('pr', 'view', prNumber, '--json', 'state,headRefOid,headRefName,baseRefName,mergeCommit,url');
  let pr = view();
  if (pr.state === 'OPEN') {
    await merge(pr);
    if (dry) return;
    pr = await poll('merge', 2, () => { const next = view(); return next.state === 'MERGED' && next.mergeCommit ? { done: next } : { wait: `PR в состоянии ${next.state}` }; });
  } else if (pr.state !== 'MERGED') {
    stop('pr', `PR ${pr.url} в состоянии ${pr.state}`);
  } else if (git('rev-parse', 'HEAD') !== pr.headRefOid || git('status', '--porcelain')) {
    stop('pr', `PR ${pr.url} уже влит, но HEAD не его голова или есть незакоммиченное. Новая работа не влита: новая ветка от origin/main, шаги 1-4 с новым PR`);
  }
  await verifyProd(pr.mergeCommit.oid);
}

main().catch((err) => {
  console.error(err instanceof Stop ? err.message : `[finish] ошибка: ${err.message}\n${String(err.stderr || '').trim()}`);
  process.exitCode = 1;
});
