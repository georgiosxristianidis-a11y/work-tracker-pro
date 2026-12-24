import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  checkBackdropCss,
  checkDiff,
  scanTextForSecrets,
  checkSqlContent,
  decodeJwtRole,
  checkBundleBudget,
  checkCriticalBootHtml,
  MAX_INDEX_JS_GZIP_KB,
  MAX_INDEX_NO_SUPABASE_GZIP_KB,
  MAX_SW_PRECACHE_RAW_KB,
} = require('../../scripts/gate.cjs') as {
  checkBackdropCss: (assetsDir?: string) => { ok: boolean; message?: string };
  checkDiff: (rootDir?: string, argvList?: string[]) => { ok: boolean; filesCount: number; lineDiff: number; message: string };
  scanTextForSecrets: (text: string, label: string, opts?: { checkFallbacks?: boolean }) => string[];
  checkSqlContent: (sql: string, label: string) => string[];
  decodeJwtRole: (token: string) => string | null;
  checkBundleBudget: (assetsDir?: string) => { ok: boolean; indexKb?: number; indexMaxKb?: number; vendorReactKb?: number; message?: string };
  checkCriticalBootHtml: (distDir?: string) => { ok: boolean; swPrecacheKb?: number; message?: string };
  MAX_INDEX_JS_GZIP_KB: number;
  MAX_INDEX_NO_SUPABASE_GZIP_KB: number;
  MAX_SW_PRECACHE_RAW_KB: number;
};
const { classOf, extractBlockedIssues } = require('../../scripts/finish.cjs') as {
  classOf: (filePath: string) => string;
  extractBlockedIssues: (output: string) => string[];
};

function makeFakeJwt(payload: Record<string, unknown>): string {
  const b64url = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return [b64url({ alg: 'HS256', typ: 'JWT' }), b64url(payload), 'sig_placeholder_123456'].join('.');
}

test('gate secrets - catches secret signatures, service_role JWT, and non-empty env fallbacks', () => {
  const fakeGoogleKey = ['AIza', 'Sy', 'A'.repeat(33)].join('');
  const fakeGithubPat = ['ghp', '_', 'a'.repeat(36)].join('');
  const fakeSupabaseSecret = ['sb_secret', '_', 'X'.repeat(24)].join('');
  const fakeServiceJwt = makeFakeJwt({ iss: 'supabase', role: 'service_role', iat: 1700000000 });
  const fakeFallback = "const s = process.env.JWT_SECRET || 'hardcoded-dev-secret';";

  assert.equal(decodeJwtRole(fakeServiceJwt), 'service_role');
  assert.ok(scanTextForSecrets(fakeGoogleKey, 'fixture.ts').length > 0);
  assert.ok(scanTextForSecrets(fakeGithubPat, 'fixture.ts').length > 0);
  assert.ok(scanTextForSecrets(fakeSupabaseSecret, 'fixture.ts').length > 0);
  assert.ok(scanTextForSecrets(fakeServiceJwt, 'fixture.js', { checkFallbacks: false }).length > 0);
  assert.ok(scanTextForSecrets(fakeFallback, 'fixture.ts').length > 0);
});

test('gate secrets - allows sb_publishable_, anon JWT, and empty env fallback', () => {
  const fakePublishable = ['sb_publishable', '_', 'P'.repeat(24)].join('');
  const fakeAnonJwt = makeFakeJwt({ iss: 'supabase', role: 'anon', iat: 1700000000 });
  const emptyFallback = "const k = import.meta.env.VITE_SUPABASE_ANON_KEY || '';";
  const emptyServerFallback = "const s = process.env.GEMINI_API_KEY || '';";

  assert.equal(decodeJwtRole(fakeAnonJwt), 'anon');
  assert.deepEqual(scanTextForSecrets(fakePublishable, 'dist/app.js', { checkFallbacks: false }), []);
  assert.deepEqual(scanTextForSecrets(fakeAnonJwt, 'dist/app.js', { checkFallbacks: false }), []);
  assert.deepEqual(scanTextForSecrets(emptyFallback, 'src/lib/supabase.ts'), []);
  assert.deepEqual(scanTextForSecrets(emptyServerFallback, 'api/test.ts'), []);
});

test('gate sql/rls - catches missing RLS, permissive using(true), and SECURITY DEFINER without search_path', () => {
  const missingRls = 'create table public.orders (id uuid primary key);';
  assert.ok(checkSqlContent(missingRls, 'bad1.sql').some((m) => m.includes('enable row level security')));

  const permissive = `
    create table public.items (id uuid primary key);
    alter table public.items enable row level security;
    create policy "open" on public.items for select using (true);
  `;
  assert.ok(checkSqlContent(permissive, 'bad2.sql').some((m) => m.includes('rls-allow-public')));

  const annotatedPermissive = `
    create table public.items (id uuid primary key);
    alter table public.items enable row level security;
    -- rls-allow-public: intentionally public catalog
    create policy "open" on public.items for select using (true);
  `;
  assert.deepEqual(checkSqlContent(annotatedPermissive, 'ok-annotated.sql'), []);

  const unsafeDefiner = `
    create or replace function public.do_thing()
    returns void
    language sql
    security definer
    as $$ select 1; $$;
  `;
  assert.ok(checkSqlContent(unsafeDefiner, 'bad3.sql').some((m) => m.includes('set search_path')));

  // Regression: SECURITY DEFINER placed after $$ ... $$ body
  const trailingDefiner = `
    create or replace function public.do_other()
    returns void
    as $$ select 1; $$
    language sql
    security definer;
  `;
  assert.ok(checkSqlContent(trailingDefiner, 'bad4.sql').some((m) => m.includes('set search_path')));

  // Regression: cross-statement policy bypass (policy on a + index on b must NOT satisfy b)
  const crossStmt = `
    create table public.a (id uuid primary key);
    alter table public.a enable row level security;
    create policy "own a" on public.a for select using (auth.uid() = id);
    create table public.b (id uuid primary key);
    alter table public.b enable row level security;
    create index idx_b on public.b (id);
  `;
  assert.ok(checkSqlContent(crossStmt, 'bad5.sql').some((m) => m.includes("table 'public.b'")));

  // Regression: non-public schema table
  const customSchema = `
    create table app.secrets (id uuid primary key);
  `;
  assert.ok(checkSqlContent(customSchema, 'bad6.sql').some((m) => m.includes("table 'app.secrets'")));
});

test('gate sql/rls - passes real supabase/schema.sql and deny-all supabase/keepalive.sql', () => {
  const root = path.resolve(import.meta.dirname, '..', '..');
  const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
  const keepaliveSql = fs.readFileSync(path.join(root, 'supabase', 'keepalive.sql'), 'utf8');

  assert.deepEqual(checkSqlContent(schemaSql, 'supabase/schema.sql'), []);
  assert.deepEqual(checkSqlContent(keepaliveSql, 'supabase/keepalive.sql'), []);
  assert.equal(
    /on\s+conflict\s*\(\s*code\s*\)\s+do\s+update/i.test(schemaSql),
    false,
    'pairing_codes must never overwrite owner_uid on code conflict (hijack vector)'
  );
  assert.match(schemaSql, /on\s+conflict\s*\(\s*code\s*\)\s+do\s+nothing/i);
});

test('gate bundle budget - passes within gzip ceilings and rejects missing or bloated chunks', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-bundle-gate-'));
  try {
    assert.equal(checkBundleBudget(tmpDir).ok, false);
    fs.writeFileSync(path.join(tmpDir, 'index-test1.js'), 'console.log(1);');
    fs.writeFileSync(path.join(tmpDir, 'vendor-react-test1.js'), 'console.log(2);');
    const passRes = checkBundleBudget(tmpDir);
    assert.equal(passRes.ok, true);

    fs.writeFileSync(path.join(tmpDir, 'index-test1.js'), crypto.randomBytes((MAX_INDEX_JS_GZIP_KB + 4) * 1024));
    const failRes = checkBundleBudget(tmpDir);
    assert.equal(failRes.ok, false);
    assert.match(failRes.message ?? '', /Bundle gzip budget exceeded/);

    // Wrapper call string 'signInAnonymously' without SDK classes must stay under the 43 KB ceiling
    const midPayload = crypto.randomBytes((MAX_INDEX_NO_SUPABASE_GZIP_KB + 4) * 1024);
    fs.writeFileSync(
      path.join(tmpDir, 'index-test1.js'),
      Buffer.concat([Buffer.from('client.auth.signInAnonymously();'), midPayload])
    );
    const wrapperOnlyRes = checkBundleBudget(tmpDir);
    assert.equal(wrapperOnlyRes.ok, false);
    assert.equal(wrapperOnlyRes.indexMaxKb, undefined);
    assert.match(wrapperOnlyRes.message ?? '', new RegExp(`> ${MAX_INDEX_NO_SUPABASE_GZIP_KB}KB`));

    // Actual inlined Supabase SDK marker allows the 95 KB ceiling
    fs.writeFileSync(
      path.join(tmpDir, 'index-test1.js'),
      Buffer.concat([Buffer.from('class GoTrueClient{}'), midPayload])
    );
    const sdkInlinedRes = checkBundleBudget(tmpDir);
    assert.equal(sdkInlinedRes.ok, true);
    assert.equal(sdkInlinedRes.indexMaxKb, MAX_INDEX_JS_GZIP_KB);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('gate critical boot html - rejects eager vendor-motion/supabase leaks and bloated SW precache', () => {
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-boot-html-'));
  try {
    fs.mkdirSync(path.join(tmpDist, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(tmpDist, 'assets', 'app.js'), 'x'.repeat(1024));
    fs.writeFileSync(
      path.join(tmpDist, 'index.html'),
      '<script type="module" src="/assets/index-abc.js"></script><link rel="modulepreload" href="/assets/vendor-react-123.js">'
    );
    fs.writeFileSync(
      path.join(tmpDist, 'sw.js'),
      'precacheAndRoute([{url:"assets/app.js",revision:null}])'
    );
    const passRes = checkCriticalBootHtml(tmpDist);
    assert.equal(passRes.ok, true);
    assert.equal(passRes.swPrecacheKb, 1);

    fs.writeFileSync(
      path.join(tmpDist, 'index.html'),
      '<link rel="modulepreload" href="/assets/vendor-motion-xyz.js">'
    );
    const motionLeak = checkCriticalBootHtml(tmpDist);
    assert.equal(motionLeak.ok, false);
    assert.match(motionLeak.message ?? '', /vendor-motion/);

    fs.writeFileSync(
      path.join(tmpDist, 'index.html'),
      '<script type="module" src="/assets/index-abc.js"></script>'
    );
    fs.writeFileSync(path.join(tmpDist, 'assets', 'huge.js'), Buffer.alloc((MAX_SW_PRECACHE_RAW_KB + 10) * 1024));
    fs.writeFileSync(
      path.join(tmpDist, 'sw.js'),
      'precacheAndRoute([{url:"assets/huge.js",revision:null}])'
    );
    const swBloat = checkCriticalBootHtml(tmpDist);
    assert.equal(swBloat.ok, false);
    assert.match(swBloat.message ?? '', /SW precache budget exceeded/);

    fs.writeFileSync(path.join(tmpDist, 'sw.js'), '/* malformed sw */');
    assert.equal(checkCriticalBootHtml(tmpDist).ok, false);

    fs.unlinkSync(path.join(tmpDist, 'sw.js'));
    assert.equal(checkCriticalBootHtml(tmpDist).ok, false);
  } finally {
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});

test('gate backdrop css - allows secondary 0/0 css chunk, @supports, and --tw custom props; rejects empty dir, mismatch, or wrong order', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-backdrop-gate-'));
  try {
    assert.equal(checkBackdropCss(tmpDir).ok, false, 'empty assets dir without CSS must fail');

    fs.writeFileSync(path.join(tmpDir, 'fonts.css'), '@font-face{font-family:Epilogue;}');
    assert.equal(checkBackdropCss(tmpDir).ok, false, 'all-zero css chunks without any -webkit-backdrop-filter must fail');

    fs.writeFileSync(
      path.join(tmpDir, 'index.css'),
      ':root{--tw-backdrop-filter:blur(4px)}@supports (backdrop-filter:blur(1px)){.glass{-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}}'
    );
    assert.equal(checkBackdropCss(tmpDir).ok, true);

    fs.writeFileSync(
      path.join(tmpDir, 'index.css'),
      '@supports (backdrop-filter:blur(1px)){.bypass{-webkit-backdrop-filter:blur(12px)}}'
    );
    assert.equal(checkBackdropCss(tmpDir).ok, false, '@supports header must not balance missing backdrop-filter inside rule');

    fs.writeFileSync(
      path.join(tmpDir, 'index.css'),
      '.bad{backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}'
    );
    assert.equal(checkBackdropCss(tmpDir).ok, false);

    fs.writeFileSync(path.join(tmpDir, 'index.css'), '.unpaired{backdrop-filter:blur(12px)}');
    assert.equal(checkBackdropCss(tmpDir).ok, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('gate checkDiff - counts lines in untracked files and enforces >80 line limit', () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-diff-gate-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: tmpRepo });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpRepo });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpRepo });
    fs.writeFileSync(path.join(tmpRepo, 'seed.txt'), 'seed\n');
    execFileSync('git', ['add', 'seed.txt'], { cwd: tmpRepo });
    execFileSync('git', ['commit', '-qm', 'init'], { cwd: tmpRepo });

    const lines85 = Array.from({ length: 85 }, (_, i) => `const x${i} = ${i};`).join('\n') + '\n';
    fs.writeFileSync(path.join(tmpRepo, 'untracked.ts'), lines85);

    const blocked = checkDiff(tmpRepo, []);
    assert.equal(blocked.ok, false);
    assert.equal(blocked.filesCount, 1);
    assert.equal(blocked.lineDiff, 85);

    const bypassed = checkDiff(tmpRepo, ['--bypass-diff-limit']);
    assert.equal(bypassed.ok, true);
    assert.equal(bypassed.lineDiff, 85);

    // Regression: staged >80 lines with reverted working tree must still be caught via --cached numstat
    execFileSync('git', ['add', 'untracked.ts'], { cwd: tmpRepo });
    fs.writeFileSync(path.join(tmpRepo, 'untracked.ts'), 'const x = 1;\n');
    const stagedBypassAttempt = checkDiff(tmpRepo, []);
    assert.equal(stagedBypassAttempt.ok, false);
    assert.ok(stagedBypassAttempt.lineDiff >= 85);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('finish helpers - classifies supabase/project.json as infra and ignores INFO lines in agent guard', () => {
  assert.equal(classOf('supabase/project.json'), 'infra');
  assert.equal(classOf('supabase/schema.sql'), 'db');
  assert.equal(classOf('scripts/gate.cjs'), 'infra');

  const sampleOutput = [
    '[AGENT-GUARD] INFO — parallel activity (not blocking):',
    '  - Foreign worktree: C:/repo/.claude/worktrees/a [detached, clean]',
    '  - Open PR: 99 | feat: demo',
    '[AGENT-GUARD] BLOCKED — dirty foreign worktree:',
    '  - Foreign worktree: C:/repo/.worktrees/b [worktree/b, dirty]',
    '[AGENT-GUARD] Ask its owner to commit or clean it, or pass --force explicitly.',
  ].join('\n');
  assert.deepEqual(extractBlockedIssues(sampleOutput), [
    'Foreign worktree: C:/repo/.worktrees/b [worktree/b, dirty]',
  ]);
});
