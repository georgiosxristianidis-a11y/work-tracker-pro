const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execSync } = require('child_process');

const projectRoot = path.resolve(__dirname, '..');
const HEX_EXEMPT_FILES = new Set(['Logo.tsx', 'BrandedQRCode.tsx']); // Brand mark & QR scan contrast require fixed colors
const MAX_CORE_COMPONENT_HEX = 0; // Zero hardcoded #hex allowed in core Work Tracker Pro UI
const MAX_LAB_COMPONENT_HEX = 35; // Isolated quarantine ceiling for experimental financial-dashboard/
const MAX_INDEX_JS_GZIP_KB = 95; // Entry bundle gzip ceiling when Supabase SDK is inlined (~87.8 KB baseline)
const MAX_INDEX_NO_SUPABASE_GZIP_KB = 28; // Entry bundle gzip ceiling with lazy Supabase/i18n/pairing/WebGL (~24.2 KB baseline)
const MAX_VENDOR_REACT_GZIP_KB = 74; // React 19.3 + Zustand vendor chunk gzip ceiling (~69.1 KB baseline without recharts deps)
const MAX_SW_PRECACHE_RAW_KB = 820; // Core offline SW precache ceiling (~755 KB baseline incl. vendor-motion for offline Calendar/Settings, down from 1640 KB)

function countComponentHex(dir, skipDirName = null) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory() && ent.name === skipDirName) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) total += countComponentHex(full, skipDirName);
    else if (/\.(ts|tsx)$/.test(ent.name) && !HEX_EXEMPT_FILES.has(ent.name)) {
      const matches = fs.readFileSync(full, 'utf8').match(/#[0-9a-fA-F]{3,8}\b/g);
      if (matches) total += matches.length;
    }
  }
  return total;
}

function checkBackdropCss(assetsDir = path.join(projectRoot, 'dist/assets')) {
  const cssFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir).filter(f => f.endsWith('.css')) : [];
  if (cssFiles.length === 0) {
    return { ok: false, message: 'No CSS files found in dist/assets.' };
  }
  let totalWk = 0;
  for (const file of cssFiles) {
    const css = fs.readFileSync(path.join(assetsDir, file), 'utf8');
    const blocks = css.match(/\{[^{}]*\}/g) || [];
    for (const block of blocks) {
      const wkMatches = block.match(/(?<![-\w])-webkit-backdrop-filter:/g) || [];
      const stdMatches = block.match(/(?<![-\w])backdrop-filter:/g) || [];
      totalWk += wkMatches.length;
      if (wkMatches.length !== stdMatches.length) {
        return { ok: false, message: `Backdrop-filter mismatch in dist/assets/${file} (webkit=${wkMatches.length}, std=${stdMatches.length}). Pair every backdrop-filter with -webkit-backdrop-filter.` };
      }
      if (stdMatches.length > 0) {
        const wkIdx = block.search(/(?<![-\w])-webkit-backdrop-filter:/);
        const stdIdx = block.search(/(?<![-\w])backdrop-filter:/);
        if (wkIdx === -1 || wkIdx > stdIdx) {
          return { ok: false, message: `Backdrop-filter order mismatch in dist/assets/${file}. Put -webkit-backdrop-filter first.` };
        }
      }
    }
  }
  if (totalWk === 0) {
    return { ok: false, message: 'No -webkit-backdrop-filter found across dist/assets/*.css.' };
  }
  return { ok: true };
}

function checkDesignTokens() {
  const coreHex = countComponentHex(path.join(projectRoot, 'src/components'), 'financial-dashboard');
  const labHex = countComponentHex(path.join(projectRoot, 'src/components/financial-dashboard'));
  if (coreHex > MAX_CORE_COMPONENT_HEX) {
    return { ok: false, message: `Core #hex ratchet exceeded: ${coreHex} > ${MAX_CORE_COMPONENT_HEX}. Use CSS tokens from src/index.css.` };
  }
  if (labHex > MAX_LAB_COMPONENT_HEX) {
    return { ok: false, message: `Lab #hex quarantine exceeded: ${labHex} > ${MAX_LAB_COMPONENT_HEX}.` };
  }
  const cssRes = checkBackdropCss();
  if (!cssRes.ok) return cssRes;
  return { ok: true, coreHex, labHex };
}

function runCommand(cmd, options = {}) {
  try {
    const output = execSync(cmd, {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
      ...options
    });
    return { success: true, code: 0, output };
  } catch (err) {
    const stdout = err.stdout ? err.stdout.toString() : '';
    const stderr = err.stderr ? err.stderr.toString() : '';
    return {
      success: false,
      code: err.status || 1,
      output: (stdout + '\n' + stderr).trim()
    };
  }
}

function filterNoise(rawText, maxLines = 14) {
  if (!rawText) return 'Unknown error (empty output)';
  
  // Cursor-style LSP diagnostic parsing: file(line,col): error TSXXXX: message
  const tsErrorRegex = /^([^\s(]+)\((\d+),(\d+)\):\s*error\s*(TS\d+):\s*(.+)$/gm;
  const diagnostics = [];
  let match;
  while ((match = tsErrorRegex.exec(rawText)) !== null) {
    const [, relFile, lineStr, colStr, code, msg] = match;
    const lineNum = parseInt(lineStr, 10);
    let codeSnippet = '';
    try {
      const fullPath = path.resolve(projectRoot, relFile);
      if (fs.existsSync(fullPath)) {
        const fileLines = fs.readFileSync(fullPath, 'utf8').split('\n');
        if (fileLines[lineNum - 1]) {
          codeSnippet = `\n    > ${lineNum} | ${fileLines[lineNum - 1].trim()}`;
        }
      }
    } catch (_) {}
    diagnostics.push(`[LSP DIAGNOSTIC] ${relFile}:${lineNum}:${colStr} [${code}]\n    ${msg}${codeSnippet}`);
  }

  if (diagnostics.length > 0) {
    return diagnostics.slice(0, 4).join('\n\n');
  }

  const lines = rawText.split('\n')
    .map(l => l.trimEnd())
    .filter(l => l.length > 0 && !l.includes('node_modules') && !l.startsWith('npm warn'));
  return lines.slice(0, maxLines).join('\n');
}

function countFileLines(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0) return 0;
    const buf = fs.readFileSync(filePath);
    if (buf.includes(0)) return 0;
    const text = buf.toString('utf8').replace(/\r\n/g, '\n').replace(/\n$/, '');
    return text.length === 0 ? 0 : text.split('\n').length;
  } catch (_) {
    return 0;
  }
}

function sumNumstat(cmd, rootDir) {
  try {
    const out = execSync(cmd, { cwd: rootDir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    if (!out) return 0;
    let sum = 0;
    out.split('\n').forEach(line => {
      const parts = line.split('\t');
      if (parts.length >= 2) {
        sum += (parseInt(parts[0], 10) || 0) + (parseInt(parts[1], 10) || 0);
      }
    });
    return sum;
  } catch (_) {
    return 0;
  }
}

function checkDiff(rootDir = projectRoot, argvList = process.argv) {
  try {
    const statusOut = execSync('git status --porcelain=v1 -z -uall', { cwd: rootDir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    if (!statusOut) {
      return { ok: true, filesCount: 0, lineDiff: 0, message: 'clean' };
    }
    const tokens = statusOut.split('\0');
    const seenPaths = new Set();
    const trackedPaths = new Set();
    const untrackedPaths = [];
    for (let i = 0; i < tokens.length; i++) {
      const entry = tokens[i];
      if (!entry) continue;
      const xy = entry.slice(0, 2);
      const relPath = entry.slice(3);
      seenPaths.add(relPath);
      if (xy[0] === 'R' || xy[0] === 'C') {
        i++;
        trackedPaths.add(relPath);
      } else if (xy === '??') {
        untrackedPaths.push(relPath);
      } else {
        trackedPaths.add(relPath);
      }
    }
    const filesCount = seenPaths.size;
    if (filesCount === 0) {
      return { ok: true, filesCount: 0, lineDiff: 0, message: 'clean' };
    }

    let untrackedLines = 0;
    for (const relPath of untrackedPaths) {
      if (!trackedPaths.has(relPath)) {
        untrackedLines += countFileLines(path.join(rootDir, relPath));
      }
    }
    const trackedDiff = Math.max(
      sumNumstat('git diff --numstat HEAD', rootDir),
      sumNumstat('git diff --cached --numstat HEAD', rootDir)
    );
    const lineDiff = trackedDiff + untrackedLines;

    const maxFiles = 3;
    const maxLines = 80;
    const bypass = argvList.includes('--bypass-diff-limit');

    if (!bypass && (filesCount > maxFiles || lineDiff > maxLines)) {
      return {
        ok: false,
        filesCount,
        lineDiff,
        message: `Diff limit exceeded: ${filesCount} files (max ${maxFiles}), ${lineDiff} lines (max ${maxLines}). Plan approval required.`
      };
    }

    return { ok: true, filesCount, lineDiff, message: `${filesCount} files, ${lineDiff} lines` };
  } catch (err) {
    return { ok: true, filesCount: 0, lineDiff: 0, message: 'git check skipped' };
  }
}

function decodeJwtRole(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    return typeof payload.role === 'string' ? payload.role : null;
  } catch (_) {
    return null;
  }
}

const SECRET_PATTERNS = [
  { name: 'Google API key', regex: /AIza[0-9A-Za-z_-]{35}/ },
  { name: 'Secret API key (sk-*)', regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: 'GitHub PAT', regex: /\bghp_[A-Za-z0-9]{36}\b/ },
  { name: 'Supabase secret key', regex: /\bsb_secret_[A-Za-z0-9_-]{10,}\b/ },
  { name: 'Private key block', regex: /-----BEGIN [A-Z ]+PRIVATE KEY-----/ },
];

const FALLBACK_SECRET_REGEX =
  /\b(?:process|import\.meta)\.env\.[A-Z0-9_]*(?:SECRET|API_KEY|PRIVATE_KEY|SERVICE_ROLE|TOKEN)[A-Z0-9_]*\s*(?:\|\||\?\?)\s*(['"`])(?!\1)[^'"`]+\1/;

const JWT_REGEX = /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;

function scanTextForSecrets(text, fileLabel, options = {}) {
  const { checkFallbacks = true } = options;
  const findings = [];

  for (const { name, regex } of SECRET_PATTERNS) {
    if (regex.test(text)) {
      findings.push(`${fileLabel}: ${name} detected`);
    }
  }

  let jwtMatch;
  JWT_REGEX.lastIndex = 0;
  while ((jwtMatch = JWT_REGEX.exec(text)) !== null) {
    const role = decodeJwtRole(jwtMatch[0]);
    if (role === 'service_role') {
      findings.push(`${fileLabel}: Supabase service_role JWT detected`);
    }
  }

  if (checkFallbacks && FALLBACK_SECRET_REGEX.test(text)) {
    findings.push(`${fileLabel}: non-empty fallback secret in env expression`);
  }

  return findings;
}

function collectFiles(dir, exts) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      results.push(...collectFiles(full, exts));
    } else if (exts.test(ent.name)) {
      results.push(full);
    }
  }
  return results;
}

function checkSecrets(rootDir = projectRoot) {
  const findings = [];

  // 1. Tracked .env* files (allow .env.example / .env.sample / .env.template)
  try {
    const tracked = execSync('git ls-files', { cwd: rootDir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
      .split(/\r?\n/)
      .filter(Boolean);
    for (const rel of tracked) {
      if (/(^|\/)\.env(\..+)?$/i.test(rel) && !/\.env\.(example|sample|template)$/i.test(rel)) {
        findings.push(`${rel}: tracked env file is forbidden`);
      }
    }
  } catch (_) {
    // non-git environment
  }

  // 2. Source directories + root config files
  const sourceDirs = ['src', 'api', 'scripts', 'supabase', '.github'];
  for (const relDir of sourceDirs) {
    for (const full of collectFiles(path.join(rootDir, relDir), /\.(ts|tsx|js|cjs|mjs|sql|yml|yaml)$/)) {
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      const content = fs.readFileSync(full, 'utf8');
      findings.push(...scanTextForSecrets(content, rel, { checkFallbacks: true }));
    }
  }
  for (const rootFile of ['vite.config.ts', 'index.html', 'vercel.json']) {
    const full = path.join(rootDir, rootFile);
    if (fs.existsSync(full)) {
      const content = fs.readFileSync(full, 'utf8');
      findings.push(...scanTextForSecrets(content, rootFile, { checkFallbacks: true }));
    }
  }

  // 3. Built client assets (dist/assets/*.js)
  const distAssetsDir = path.join(rootDir, 'dist', 'assets');
  for (const full of collectFiles(distAssetsDir, /\.js$/)) {
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    const content = fs.readFileSync(full, 'utf8');
    findings.push(...scanTextForSecrets(content, rel, { checkFallbacks: false }));
  }

  if (findings.length > 0) {
    return { ok: false, findings, message: `Secret gate failed:\n  - ${findings.slice(0, 6).join('\n  - ')}` };
  }
  return { ok: true, findings: [] };
}

function checkSqlContent(sql, fileLabel) {
  const findings = [];
  const lines = sql.split(/\r?\n/);

  // 1. Permissive policy check: using (true) / with check (true) without explicit annotation
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*--/.test(line)) continue;
    const codePart = line.replace(/--.*$/, '');
    if (/\b(?:using|with\s+check)\s*\(\s*true\s*\)/i.test(codePart)) {
      const prevLine = i > 0 ? lines[i - 1] : '';
      if (!/--\s*rls-allow-public:/i.test(line) && !/--\s*rls-allow-public:/i.test(prevLine)) {
        findings.push(`${fileLabel}:${i + 1}: permissive RLS predicate (true) requires '-- rls-allow-public: <reason>'`);
      }
    }
  }

  // Strip SQL comments for structural checks
  const cleanSql = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\r\n]*/g, ' ');

  // 2. Every CREATE TABLE must enable RLS + declare a policy OR revoke all
  const tableRegex = /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\.)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/gi;
  const tables = new Map();
  let tMatch;
  while ((tMatch = tableRegex.exec(cleanSql)) !== null) {
    const schema = tMatch[1] ? tMatch[1].toLowerCase() : null;
    const name = tMatch[2].toLowerCase();
    tables.set(schema ? `${schema}.${name}` : name, { schema, name });
  }

  for (const [label, { schema, name }] of tables) {
    const schemaPrefix = schema
      ? `(?:"?${schema}"?\\.)?`
      : '(?:(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?)\\.)?';
    const rlsRegex = new RegExp(`\\balter\\s+table\\s+(?:only\\s+)?${schemaPrefix}"?${name}"?\\s+enable\\s+row\\s+level\\s+security\\b`, 'i');
    if (!rlsRegex.test(cleanSql)) {
      findings.push(`${fileLabel}: table '${label}' missing 'enable row level security'`);
    }
    const policyRegex = new RegExp(`\\bcreate\\s+policy\\s+[^;]*?\\bon\\s+${schemaPrefix}"?${name}"?\\b`, 'i');
    const revokeRegex = new RegExp(`\\brevoke\\s+all\\s+(?:privileges\\s+)?on\\s+(?:table\\s+)?${schemaPrefix}"?${name}"?\\b`, 'i');
    if (!policyRegex.test(cleanSql) && !revokeRegex.test(cleanSql)) {
      findings.push(`${fileLabel}: table '${label}' must define at least one policy or 'revoke all on table'`);
    }
  }

  // 3. Every SECURITY DEFINER function must set search_path (handles attributes before OR after body)
  const strippedBodies = cleanSql.replace(/\$([a-zA-Z0-9_]*)\$[\s\S]*?\$\1\$/g, '$$BODY$$');
  const fnStmtRegex = /\bcreate\s+(?:or\s+replace\s+)?function\s+([a-zA-Z0-9_."]+)\s*\([^;]*?;/gi;
  let fnMatch;
  while ((fnMatch = fnStmtRegex.exec(strippedBodies)) !== null) {
    const fnName = fnMatch[1];
    const stmt = fnMatch[0];
    if (/\bsecurity\s+definer\b/i.test(stmt) && !/\bset\s+search_path\b/i.test(stmt)) {
      findings.push(`${fileLabel}: SECURITY DEFINER function '${fnName}' missing 'set search_path'`);
    }
  }

  return findings;
}

function checkSqlRls(rootDir = projectRoot) {
  const sqlDir = path.join(rootDir, 'supabase');
  if (!fs.existsSync(sqlDir)) return { ok: true, findings: [] };

  const findings = [];
  for (const full of collectFiles(sqlDir, /\.sql$/)) {
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    const sql = fs.readFileSync(full, 'utf8');
    findings.push(...checkSqlContent(sql, rel));
  }

  if (findings.length > 0) {
    return { ok: false, findings, message: `SQL/RLS gate failed:\n  - ${findings.slice(0, 6).join('\n  - ')}` };
  }
  return { ok: true, findings: [] };
}

function checkBundleBudget(assetsDir = path.join(projectRoot, 'dist/assets')) {
  if (!fs.existsSync(assetsDir)) return { ok: false, message: `Bundle budget gate failed: missing ${assetsDir}` };
  const jsFiles = fs.readdirSync(assetsDir).filter(f => f.endsWith('.js'));
  const measureChunk = (prefix, getMaxKb) => {
    const file = jsFiles.find(f => f.startsWith(`${prefix}-`));
    if (!file) return { ok: false, kb: 0, maxKb: 0, message: `Bundle budget gate failed: missing ${prefix}-*.js chunk` };
    const raw = fs.readFileSync(path.join(assetsDir, file));
    const maxKb = getMaxKb(raw);
    const kb = Number((zlib.gzipSync(raw).length / 1024).toFixed(1));
    return kb <= maxKb ? { ok: true, kb, maxKb } : { ok: false, kb, maxKb, message: `Bundle gzip budget exceeded for ${file}: ${kb}KB > ${maxKb}KB` };
  };
  const hasSupabaseSdk = (raw) => raw.includes('GoTrueClient') || raw.includes('RealtimeClient');
  const idx = measureChunk('index', raw => hasSupabaseSdk(raw) ? MAX_INDEX_JS_GZIP_KB : MAX_INDEX_NO_SUPABASE_GZIP_KB);
  if (!idx.ok) return idx;
  const react = measureChunk('vendor-react', () => MAX_VENDOR_REACT_GZIP_KB);
  if (!react.ok) return react;
  return { ok: true, indexKb: idx.kb, indexMaxKb: idx.maxKb, vendorReactKb: react.kb };
}

function checkCriticalBootHtml(distDir = path.join(projectRoot, 'dist')) {
  const htmlPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(htmlPath)) {
    return { ok: false, message: `Critical boot gate failed: missing ${htmlPath}` };
  }
  const html = fs.readFileSync(htmlPath, 'utf8');
  const forbiddenChunks = ['vendor-motion', 'vendor-supabase', 'vendor-charts', 'vendor-pdf', 'jsQR'];
  for (const chunk of forbiddenChunks) {
    if (html.includes(chunk)) {
      return {
        ok: false,
        message: `Critical boot gate failed: ${chunk} leaked into dist/index.html eager load or modulepreload.`,
      };
    }
  }

  const swPath = path.join(distDir, 'sw.js');
  if (!fs.existsSync(swPath)) {
    return { ok: false, message: `Critical boot gate failed: missing ${swPath}` };
  }
  const sw = fs.readFileSync(swPath, 'utf8');
  const match = sw.match(/precacheAndRoute\(\[([\s\S]*?)\]/);
  if (!match) {
    return { ok: false, message: `Critical boot gate failed: could not parse precacheAndRoute manifest in ${swPath}` };
  }
  const uniqueUrls = [...new Set([...match[1].matchAll(/url:"([^"]+)"/g)].map(m => m[1]))];
  let totalBytes = 0;
  for (const rel of uniqueUrls) {
    const full = path.join(distDir, rel);
    if (fs.existsSync(full)) totalBytes += fs.statSync(full).size;
  }
  const swPrecacheKb = Number((totalBytes / 1024).toFixed(1));
  if (swPrecacheKb > MAX_SW_PRECACHE_RAW_KB) {
    return {
      ok: false,
      swPrecacheKb,
      message: `SW precache budget exceeded: ${swPrecacheKb}KB > ${MAX_SW_PRECACHE_RAW_KB}KB`,
    };
  }
  return { ok: true, swPrecacheKb };
}

function main() {
  // 1. TypeScript Check
  const tscPath = path.join(projectRoot, 'node_modules/typescript/lib/tsc.js');
  const tsconfigPath = path.join(projectRoot, 'tsconfig.json');
  const tscCmd = fs.existsSync(tscPath)
    ? `node "${tscPath}" -p "${tsconfigPath}" --noEmit`
    : `npx tsc -p "${tsconfigPath}" --noEmit`;
  const tscRes = runCommand(tscCmd);
  if (!tscRes.success) {
    console.error('[GATE] FAIL: TypeScript check failed (exit 1)');
    console.error(filterNoise(tscRes.output));
    process.exit(1);
  }

  // 2. ESLint Check
  const eslintRes = runCommand('npm run lint:eslint');
  if (!eslintRes.success) {
    console.error('[GATE] FAIL: ESLint failed (exit 1)');
    console.error(filterNoise(eslintRes.output));
    process.exit(1);
  }

  // 3. Unit Tests
  const unitRes = runCommand('npm run test:unit');
  if (!unitRes.success) {
    console.error('[GATE] FAIL: Unit tests failed (exit 1)');
    console.error(filterNoise(unitRes.output));
    process.exit(1);
  }

  // 4. Vite Build Check
  const vitePath = path.join(projectRoot, 'node_modules/vite/bin/vite.js');
  const viteCmd = fs.existsSync(vitePath)
    ? `node "${vitePath}" build "${projectRoot}"`
    : `npx vite build "${projectRoot}"`;
  const buildRes = runCommand(viteCmd);
  if (!buildRes.success) {
    console.error('[GATE] FAIL: Build failed (exit 1)');
    console.error(filterNoise(buildRes.output));
    process.exit(1);
  }

  // 5. Supabase Passport Check — ref в keep-alive и ссылках = supabase/project.json
  const passportRes = runCommand(`node "${path.join(projectRoot, 'scripts/supabase-passport.mjs')}" --check`);
  if (!passportRes.success) {
    console.error('[GATE] FAIL: Supabase passport mismatch (exit 1)');
    console.error(filterNoise(passportRes.output));
    process.exit(1);
  }

  // 6. Design Tokens & Glass Ratchet Check
  const tokenRes = checkDesignTokens();
  if (!tokenRes.ok) {
    console.error(`[GATE] FAIL: ${tokenRes.message}`);
    process.exit(1);
  }

  // 6b. Critical Bundle Gzip Budget Check
  const bundleRes = checkBundleBudget();
  if (!bundleRes.ok) {
    console.error(`[GATE] FAIL: ${bundleRes.message}`);
    process.exit(1);
  }

  // 6c. Critical Boot HTML & SW Precache Ratchet
  const bootHtmlRes = checkCriticalBootHtml();
  if (!bootHtmlRes.ok) {
    console.error(`[GATE] FAIL: ${bootHtmlRes.message}`);
    process.exit(1);
  }

  // 7. Secret & Client Bundle Gate
  const secretRes = checkSecrets();
  if (!secretRes.ok) {
    console.error(`[GATE] FAIL: ${secretRes.message}`);
    process.exit(1);
  }

  // 8. SQL / Row-Level Security Gate
  const rlsRes = checkSqlRls();
  if (!rlsRes.ok) {
    console.error(`[GATE] FAIL: ${rlsRes.message}`);
    process.exit(1);
  }

  // 9. Diff Check
  const diffCheck = checkDiff();
  if (!diffCheck.ok) {
    console.error(`[GATE] FAIL: ${diffCheck.message}`);
    console.error('Hint: Use --bypass-diff-limit if user explicitly approved a larger scope.');
    process.exit(1);
  }

  console.log(`[GATE] PASS: TypeScript OK | ESLint OK | Unit OK | Build OK | Passport OK | Secrets OK | RLS OK | CoreHex: ${tokenRes.coreHex}/${MAX_CORE_COMPONENT_HEX} | LabHex: ${tokenRes.labHex}/${MAX_LAB_COMPONENT_HEX} | IndexGz: ${bundleRes.indexKb}/${bundleRes.indexMaxKb}KB | ReactGz: ${bundleRes.vendorReactKb}/${MAX_VENDOR_REACT_GZIP_KB}KB | SwPrecache: ${bootHtmlRes.swPrecacheKb}/${MAX_SW_PRECACHE_RAW_KB}KB | Diff: ${diffCheck.message} (exit 0)`);
  process.exit(0);
}

if (require.main === module) {
  main();
}

module.exports = {
  checkBackdropCss,
  checkDiff,
  checkSecrets,
  checkSqlRls,
  checkBundleBudget,
  checkCriticalBootHtml,
  MAX_INDEX_JS_GZIP_KB,
  MAX_INDEX_NO_SUPABASE_GZIP_KB,
  MAX_VENDOR_REACT_GZIP_KB,
  MAX_SW_PRECACHE_RAW_KB,
  scanTextForSecrets,
  decodeJwtRole,
  checkSqlContent,
};
