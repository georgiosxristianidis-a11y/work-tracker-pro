// Mechanics for the /finish skill: agent guard, risk class gate, CI wait, squash merge, production deploy check.
// Usage: node scripts/finish.cjs --guard | <PR number>   [--dry-run] [--force <id>] [--sql-applied] [--infra-ok <sha7>]
const fs = require('fs');
const crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');

const PROD = 'https://work-tracker-pro-kohl.vercel.app';
const CHECK = 'Gatekeeper, Build & E2E Tests';
const argv = process.argv.slice(2);
const dry = argv.includes('--dry-run');
const valueOf = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : null);
const forceId = valueOf('--force');
const prNumber = argv.find((a, i) => /^\d+$/.test(a) && !['--force', '--infra-ok'].includes(argv[i - 1]));
const INFRA = /^(\.github|scripts|\.agents|\.claude)\/|^(package(-lock)?\.json|vercel\.json|AGENTS\.md)$|(^|\/)[^/]+\.config\.[^/]+$/;
const classOf = (path) => (path === 'supabase/project.json' ? 'infra' : /^supabase\//.test(path) ? 'db' : INFRA.test(path) ? 'infra'
  : /^(src|tests|public)\//.test(path) ? 'src' : /^docs\/|\.md$/.test(path) ? 'docs' : 'infra');

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const git = (...args) => run('git', args);
const gh = (...args) => run('gh', args);
const ghJson = (...args) => JSON.parse(gh(...args));
const isAncestor = (a, b) => spawnSync('git', ['merge-base', '--is-ancestor', a, b]).status === 0;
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

function extractBlockedIssues(output) {
  const blockedSection = (output.split('[AGENT-GUARD] BLOCKED')[1] || '').split('[AGENT-GUARD]')[0];
  return [...blockedSection.matchAll(/^ {2}- (.+?)\r?$/gm)].map((m) => m[1]).sort();
}

function guard() {
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch === 'main' || branch === 'HEAD') stop('guard', `ветка ${branch}: нужна рабочая ветка (не main и не detached HEAD)`);
  const res = spawnSync(process.execPath, ['scripts/isolate.cjs', 'check-agents'], { encoding: 'utf8' });
  const output = `${res.stdout || ''}\n${res.stderr || ''}`;
  if (res.status === 0) return log('guard', 'чисто');
  const issues = extractBlockedIssues(output);
  if (!issues.length) stop('guard', `check:agents упал без списка причин\n${output.trim().slice(-1500)}`);
  const idOf = (list) => crypto.createHash('sha1').update([branch, ...list].join('\n')).digest('hex').slice(0, 8);
  const file = git('rev-parse', '--git-path', 'finish-guard.json');
  const shown = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  let fresh = issues;
  if (forceId && forceId === idOf(shown)) {
    fresh = issues.filter((issue) => !shown.includes(issue));
    if (!fresh.length) return log('guard', `--force ${forceId}: все причины (${issues.length}) из показанного списка`);
  }
  fs.writeFileSync(file, JSON.stringify(issues));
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

function gateClass(sha) {
  git('fetch', '--quiet', 'origin', 'main');
  const files = git('diff', '--no-renames', '--name-only', `origin/main...${sha}`).split('\n').filter(Boolean);
  const rank = ['docs', 'src', 'infra', 'db'];
  log('class', `${files.map(classOf).reduce((a, b) => (rank.indexOf(b) > rank.indexOf(a) ? b : a), 'docs')}, файлов ${files.length}`);
  if (files.some((f) => classOf(f) === 'db')) {
    if (!argv.includes('--sql-applied')) stop('sql', 'PR трогает supabase/. Вливать только после слов пользователя «SQL применён»: --sql-applied');
    log('sql', 'supabase/ в диффе, передан --sql-applied');
  }
  const infra = files.filter((f) => classOf(f) === 'infra');
  if (infra.length && valueOf('--infra-ok') !== sha.slice(0, 7)) {
    stop('infra', `PR трогает гарды или неопознанные пути:\n${infra.map((f) => `  - ${f}`).join('\n')}\nПокажи список пользователю. Только после OK: повторить с --infra-ok ${sha.slice(0, 7)}`);
  }
}

async function merge(pr) {
  const sha = pr.headRefOid;
  if (pr.baseRefName !== 'main') stop('pr', `база ${pr.baseRefName}, а не main`);
  if (git('rev-parse', 'HEAD') !== sha) stop('pr', `HEAD не совпадает с головой PR ${sha.slice(0, 7)}: не запушено или чужая ветка`);
  if (git('status', '--porcelain')) stop('pr', 'есть незакоммиченные файлы');
  if (/\[(skip|ci skip|no ci|actions skip)/i.test(pr.title)) stop('pr', `заголовок «${pr.title}» отключит CI на main после squash. Переименовать PR`);
  gateClass(sha);
  await waitChecks('ci', sha);
  guard();
  git('fetch', '--quiet', 'origin', 'main');
  const ahead = git('log', '--format=%h %s', `${sha}..origin/main`);
  if (ahead) stop('main', `main ушёл вперёд, CI шёл без этих коммитов. git merge origin/main, gate, push:\n${ahead.split('\n').map((s) => `  - ${s}`).join('\n')}`);
  const args = ['pr', 'merge', prNumber, '--squash', '--match-head-commit', sha, '--subject', `${pr.title} (#${prNumber})`, '--body', `${pr.url}\nhead ${sha}`];
  if (dry) return log('merge', `dry-run: gh ${args.join(' ')}`);
  gh(...args);
  log('merge', `PR ${pr.url} влит`);
}

async function verifyProd(pr) {
  const oid = pr.mergeCommit.oid;
  git('fetch', '--quiet', 'origin', 'main');
  if (git('rev-parse', `${oid}^{tree}`) !== git('rev-parse', `${pr.headRefOid}^{tree}`)) {
    stop('tree', `дерево merge ${oid.slice(0, 7)} не равно дереву проверенной головы ${pr.headRefOid.slice(0, 7)}: в main попало не то, что прошло CI`);
  }
  log('tree', `merge ${oid.slice(0, 7)} = голова ${pr.headRefOid.slice(0, 7)}`);
  await waitChecks('main-ci', oid);
  const api = 'repos/{owner}/{repo}/deployments';
  const deployed = await poll('deploy', 10, () => {
    git('fetch', '--quiet', 'origin', 'main');
    const ours = ghJson('api', `${api}?environment=Production&per_page=30`).filter((d) => isAncestor(oid, d.sha));
    if (!ours.length) return { wait: `нет деплоя Production на ${oid.slice(0, 7)} или потомке` };
    const states = ours.map((d) => ({ sha: d.sha, state: ghJson('api', `${api}/${d.id}/statuses?per_page=1`)[0]?.state || 'pending' }));
    const ok = states.find((d) => d.state === 'success');
    if (ok) return { done: ok.sha };
    if (['failure', 'error'].includes(states[0].state)) stop('deploy', `деплой Production ${states[0].sha.slice(0, 7)}: ${states[0].state}`);
    return { wait: `деплой Production ${states[0].sha.slice(0, 7)}: ${states[0].state}` };
  });
  log('deploy', `Production success на ${deployed.slice(0, 7)}`);
  const live = await poll('version', 10, async () => {
    let res;
    try {
      res = await fetch(`${PROD}/version.json`, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
    } catch (err) {
      return { wait: `прод не ответил: ${err.message}` };
    }
    if (res.status === 404) stop('version', `на проде нет /version.json (HTTP 404). Деплой подтверждён только GitHub Deployment на ${deployed.slice(0, 7)}, SHA прода не сверен`);
    if (!res.ok) return { wait: `/version.json: HTTP ${res.status}` };
    const body = await res.json().catch(() => ({}));
    if (!body.commit) stop('version', '/version.json без commit: сборка без VERCEL_GIT_COMMIT_SHA');
    git('fetch', '--quiet', 'origin', 'main');
    if (isAncestor(oid, body.commit)) return { done: body };
    return { wait: `на проде ${body.commit.slice(0, 7)}, не потомок merge ${oid.slice(0, 7)}` };
  });
  log('prod', `прод на ${live.commit.slice(0, 7)} (потомок merge ${oid.slice(0, 7)}), версия ${live.version}`);
}

async function main() {
  process.chdir(git('rev-parse', '--show-toplevel'));
  if (argv.includes('--guard')) return guard();
  if (!prNumber) stop('args', 'нужен номер PR или --guard');
  const view = () => ghJson('pr', 'view', prNumber, '--json', 'state,title,headRefOid,headRefName,baseRefName,mergeCommit,url');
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
  await verifyProd(pr);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Stop ? err.message : `[finish] ошибка: ${err.message}\n${String(err.stderr || '').trim()}`);
    process.exitCode = 1;
  });
}

module.exports = { classOf, extractBlockedIssues };
