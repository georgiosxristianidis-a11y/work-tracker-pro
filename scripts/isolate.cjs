const fs = require('fs');
const path = require('path');
const { execSync, execFileSync } = require('child_process');

function execSafe(cmd, cwd = process.cwd()) {
  try {
    const out = execSync(cmd, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    return { ok: true, code: 0, out: out.trim() };
  } catch (err) {
    const stdout = err.stdout ? err.stdout.toString() : '';
    const stderr = err.stderr ? err.stderr.toString() : '';
    return { ok: false, code: err.status || 1, out: (stdout + '\n' + stderr).trim() };
  }
}

const scriptRoot = path.resolve(__dirname, '..');
const commonDirRes = execSafe('git rev-parse --git-common-dir', scriptRoot);
const rootDir = commonDirRes.ok ? path.dirname(path.resolve(scriptRoot, commonDirRes.out)) : scriptRoot;
const worktreesDir = path.join(rootDir, '.worktrees');
const normPath = (p) => path.resolve(p).replace(/\\/g, '/').toLowerCase();

function findGitLocks(dir, depth = 0) {
  if (depth > 3 || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name === 'objects' || e.name === 'logs' ? [] : e.isDirectory() ? findGitLocks(path.join(dir, e.name), depth + 1) : e.name.endsWith('.lock') ? [path.join(dir, e.name)] : []);
}

function checkParallelAgents(excludePath = null, ownBranch = null, force = false) {
  const cRes = execSafe('git rev-parse --git-common-dir', rootDir);
  const gitCommonDir = cRes.ok ? path.resolve(rootDir, cRes.out) : path.join(rootDir, '.git');
  const commonRoot = path.dirname(gitCommonDir);
  const repoName = path.basename(commonRoot);
  const issues = [];
  // Only a dirty foreign worktree blocks; everything else is printed as information.
  const blockers = [];
  if (process.platform === 'win32') {
    // Ancestors of this process (the agent running the guard) are skipped; CreationDate check guards against reused PIDs.
    const ps = "$all = @(Get-CimInstance Win32_Process); $byId = @{}; foreach ($x in $all) { $byId[[int]$x.ProcessId] = $x }; $anc = @{}; $p = [int]$env:AGENT_GUARD_PID; $prev = $null; while ($p -and $byId.ContainsKey($p) -and -not $anc.ContainsKey($p)) { $cur = $byId[$p]; if ($prev -and $cur.CreationDate -gt $prev.CreationDate) { break }; $anc[$p] = 1; $prev = $cur; $p = [int]$cur.ParentProcessId }; $all | Where-Object { -not $anc.ContainsKey([int]$_.ProcessId) -and ($_.Name -match '^(claude|codex|aider)(\\.exe)?$' -or $_.CommandLine -match 'claude-code|@anthropic-ai[/\\\\]claude-code|@openai[/\\\\]codex') -and $_.CommandLine -like ('*' + $env:AGENT_GUARD_REPO + '*') } | ForEach-Object { '{0} (PID {1})' -f $_.Name, $_.ProcessId }";
    try {
      const out = execFileSync('powershell', ['-NoProfile', '-Command', ps], { cwd: commonRoot, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, AGENT_GUARD_REPO: repoName, AGENT_GUARD_PID: String(process.pid) } }).trim();
      if (out) out.split(/\r?\n/).filter(Boolean).forEach((p) => issues.push(`Active agent process: ${p}`));
    } catch (_) {}
  } else {
    const psRes = execSafe('ps -eo pid=,ppid=,comm=,args=', commonRoot);
    const rows = psRes.ok ? psRes.out.split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter(Boolean) : [];
    const parentOf = new Map(rows.map((m) => [+m[1], +m[2]]));
    const ancestors = new Set();
    for (let p = process.pid; p > 0 && !ancestors.has(p); p = parentOf.get(p) || 0) ancestors.add(p);
    for (const m of rows) {
      if (!ancestors.has(+m[1]) && /(claude|codex|aider)/i.test(m[3] + ' ' + m[4]) && m[4].toLowerCase().includes(repoName.toLowerCase())) issues.push(`Active agent process: ${m[3]} (PID ${m[1]})`);
    }
  }
  const wtRes = execSafe('git worktree list --porcelain', commonRoot);
  const skip = new Set([normPath(commonRoot), normPath(excludePath || scriptRoot)]);
  if (wtRes.ok) for (const b of wtRes.out.split(/\r?\n\r?\n/)) {
    const wt = (b.match(/^worktree (.+)$/m) || [])[1];
    if (!wt || skip.has(normPath(wt))) continue;
    const br = (b.match(/^branch refs\/heads\/(.+)$/m) || [])[1] || 'detached';
    const st = execSafe('git status --porcelain', wt);
    const dirty = st.ok && Boolean(st.out);
    (dirty ? blockers : issues).push(`Foreign worktree: ${wt} [${br}, ${dirty ? 'dirty' : 'clean'}]`);
  }
  findGitLocks(gitCommonDir).forEach((l) => issues.push(`Active git lock: ${path.relative(commonRoot, l)}`));
  execSafe('git fetch --quiet origin main', commonRoot);
  const behind = execSafe('git rev-list --count main..origin/main', commonRoot);
  if (behind.ok && Number(behind.out) > 0) issues.push(`main is behind origin/main by ${behind.out} commit(s)`);
  const curBr = ownBranch || execSafe('git rev-parse --abbrev-ref HEAD', excludePath || scriptRoot).out;
  const prRes = execSafe('gh pr list --state open --limit 5', commonRoot);
  if (prRes.ok && prRes.out) for (const line of prRes.out.split(/\r?\n/).filter(Boolean)) {
    if (!(curBr && line.includes(`\t${curBr}\t`))) issues.push(`Open PR: ${line.replace(/\t+/g, ' | ')}`);
  }
  if (issues.length > 0) {
    console.warn('[AGENT-GUARD] INFO — parallel activity (not blocking):\n' + issues.map((i) => `  - ${i}`).join('\n'));
  }
  if (blockers.length > 0 && force) {
    // --force still lists every blocker so the bypass is visible in the log, it only skips the exit code.
    console.warn('[AGENT-GUARD] FORCED — continuing despite dirty foreign worktree:\n' + blockers.map((i) => `  - ${i}`).join('\n'));
    return;
  }
  if (blockers.length > 0) {
    console.error('[AGENT-GUARD] BLOCKED — dirty foreign worktree:\n' + blockers.map((i) => `  - ${i}`).join('\n') + '\n[AGENT-GUARD] Ask its owner to commit or clean it, or pass --force explicitly.');
    process.exit(1);
  }
  console.log('[AGENT-GUARD] OK — no dirty foreign worktrees.');
}

function start(name) {
  if (!name || !/^[a-zA-Z0-9-_]+$/.test(name)) {
    console.error('[ISOLATE] Invalid task name. Use alphanumeric characters, hyphens, and underscores.');
    process.exit(1);
  }

  if (!fs.existsSync(worktreesDir)) {
    fs.mkdirSync(worktreesDir, { recursive: true });
  }

  const targetPath = path.join(worktreesDir, name);
  const branchName = `worktree/${name}`;

  if (fs.existsSync(targetPath)) {
    console.error(`[ISOLATE] Worktree directory already exists: ${targetPath}`);
    process.exit(1);
  }

  const fetchRes = execSafe('git fetch --quiet origin main', rootDir);
  if (!fetchRes.ok) {
    const cached = execSafe('git rev-parse --verify --short origin/main', rootDir);
    if (!cached.ok) {
      console.error(`[ISOLATE] Failed to fetch origin/main and no local origin/main ref exists:\n${fetchRes.out}`);
      process.exit(1);
    }
    console.warn(`[ISOLATE] Warning: git fetch origin main failed; using cached origin/main (${cached.out}).`);
  }

  console.log(`[ISOLATE] Creating ephemeral worktree: ${branchName} at .worktrees/${name} (base: origin/main)`);
  const addRes = execSafe(`git worktree add --no-track -b ${branchName} "${targetPath}" origin/main`, rootDir);
  if (!addRes.ok) {
    console.error(`[ISOLATE] Failed to create git worktree:\n${addRes.out}`);
    process.exit(1);
  }

  // Link node_modules via Windows junction / symlink
  const rootNodeModules = path.join(rootDir, 'node_modules');
  const targetNodeModules = path.join(targetPath, 'node_modules');

  if (fs.existsSync(rootNodeModules) && !fs.existsSync(targetNodeModules)) {
    try {
      if (process.platform === 'win32') {
        execSync(`cmd /c mklink /j "${targetNodeModules}" "${rootNodeModules}"`, { stdio: ['pipe', 'pipe', 'pipe'] });
      } else {
        fs.symlinkSync(rootNodeModules, targetNodeModules, 'junction');
      }
      console.log('[ISOLATE] Linked node_modules (instant junction, 0 install time).');
    } catch (e) {
      console.warn('[ISOLATE] Warning: Could not create node_modules junction. Manual npm install may be needed.');
    }
  }

  console.log(`[ISOLATE] READY: Worktree isolated at .worktrees/${name}`);
  console.log(`[ISOLATE] To work: cd .worktrees/${name}`);
  process.exit(0);
}

function verify(name) {
  const targetPath = path.join(worktreesDir, name);
  if (!fs.existsSync(targetPath)) {
    console.error(`[ISOLATE] Worktree not found: ${targetPath}`);
    process.exit(1);
  }

  console.log(`[ISOLATE] Running Gatekeeper in .worktrees/${name}...`);
  const gateRes = execSafe('node scripts/gate.cjs --bypass-diff-limit', targetPath);
  if (!gateRes.ok) {
    console.error(`[ISOLATE] GATE FAILED in worktree:\n${gateRes.out}`);
    process.exit(1);
  }
  console.log(`[ISOLATE] GATE PASSED (exit 0) in .worktrees/${name}`);
  process.exit(0);
}

function merge(name) {
  const targetPath = path.join(worktreesDir, name);
  const branchName = `worktree/${name}`;

  if (!fs.existsSync(targetPath)) {
    console.error(`[ISOLATE] Worktree not found: ${targetPath}`);
    process.exit(1);
  }

  const rootBrRes = execSafe('git rev-parse --abbrev-ref HEAD', rootDir);
  const rootBranch = rootBrRes.ok ? rootBrRes.out : '';
  if (rootBranch !== 'main') {
    console.error(`[ISOLATE] Cannot merge: root checkout is on '${rootBranch || 'unknown'}', expected 'main'. Switch root to 'main' first.`);
    process.exit(1);
  }

  if (!process.argv.includes('--force')) {
    checkParallelAgents(targetPath, branchName);
  }

  console.log(`[ISOLATE] Verifying gate before merge...`);
  const gateRes = execSafe('node scripts/gate.cjs --bypass-diff-limit', targetPath);
  if (!gateRes.ok) {
    console.error(`[ISOLATE] Cannot merge: Gate failed in worktree:\n${gateRes.out}`);
    process.exit(1);
  }

  console.log(`[ISOLATE] Performing fast-forward merge into main...`);
  const mergeRes = execSafe(`git merge --ff-only ${branchName}`, rootDir);
  if (!mergeRes.ok) {
    console.error(`[ISOLATE] Fast-forward merge failed:\n${mergeRes.out}`);
    process.exit(1);
  }

  console.log(`[ISOLATE] Merge complete for: ${name}. Worktree/branch kept until verified on prod; then run: npm run isolate abort ${name}`);
  process.exit(0);
}

function abort(name, isMerged = false) {
  const targetPath = path.join(worktreesDir, name);
  const branchName = `worktree/${name}`;
  const targetNodeModules = path.join(targetPath, 'node_modules');

  // Unlink Windows directory junction BEFORE git worktree remove --force so git never traverses into root node_modules
  if (fs.existsSync(targetNodeModules)) {
    if (process.platform === 'win32') {
      execSafe(`cmd /c rmdir "${targetNodeModules}"`, rootDir);
    } else {
      try { fs.unlinkSync(targetNodeModules); } catch (_) {}
    }
  }

  // Remove worktree
  execSafe(`git worktree remove --force "${targetPath}"`, rootDir);
  if (fs.existsSync(targetPath)) {
    try {
      fs.rmSync(targetPath, { recursive: true, force: true });
    } catch (_) {}
  }

  // Delete branch
  execSafe(`git branch -D ${branchName}`, rootDir);

  if (!isMerged) {
    console.log(`[ISOLATE] Wiped worktree and branch: ${name} (clean rollback, 0 leftover diff)`);
  }
}

const [,, cmd, taskName] = process.argv;

if (cmd === 'check-agents') {
  checkParallelAgents(null, null, process.argv.includes('--force'));
  process.exit(0);
}

if (!cmd || !taskName) {
  console.log('Usage: node scripts/isolate.cjs <start|verify|merge|abort|check-agents> [task_name]');
  process.exit(1);
}

if (cmd === 'start') {
  start(taskName);
} else if (cmd === 'verify') {
  verify(taskName);
} else if (cmd === 'merge') {
  merge(taskName);
} else if (cmd === 'abort') {
  abort(taskName);
} else {
  console.error(`[ISOLATE] Unknown command: ${cmd}`);
  process.exit(1);
}
