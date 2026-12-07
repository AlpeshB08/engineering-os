/**
 * Repository test layout scan — E2E inventory, unit conventions, config discovery.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileExists } from '../paths.js';

export const E2E_SEARCH_DIRS = [
  'e2e',
  'tests/e2e',
  'test/e2e',
  'playwright',
  'cypress',
  'cypress/e2e',
  'tests/playwright',
  'tests/cypress',
  'specs/e2e',
  'integration',
  'tests/integration',
  'test/integration',
];

const E2E_PACKAGE_TO_FRAMEWORK = [
  ['@playwright/test', 'playwright'],
  ['playwright', 'playwright'],
  ['cypress', 'cypress'],
  ['@cypress/playwright', 'cypress'],
  ['puppeteer', 'puppeteer'],
  ['webdriverio', 'webdriverio'],
  ['@wdio/cli', 'webdriverio'],
  ['testcafe', 'testcafe'],
];

const E2E_CONFIG_BASENAMES = [
  'playwright.config',
  'cypress.config',
  'wdio.conf',
  'puppeteer.config',
  '.testcaferc',
];

const E2E_CONFIG_EXTS = ['ts', 'js', 'mjs', 'cjs', 'mts', 'cts', 'json'];

const E2E_SCRIPT_NAME = /^(test:)?e2e$|^e2e:|^playwright$|^test:playwright$|^cypress$|^test:cypress$|^wdio$|^testcafe$/i;

const IGNORE = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.next', '.engineering-os']);
const SPEC_FILE = /\.(spec|test|cy|e2e)\.[cm]?[jt]sx?$/i;
const UNIT_FILE = /\.(spec|test)\.[cm]?[jt]sx?$/i;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function readHead(file, max = 12000) {
  try {
    return fs.readFileSync(file, 'utf8').slice(0, max);
  } catch {
    return '';
  }
}

function extractTitles(text = '') {
  const titles = [];
  const patterns = [
    /\btest(?:\.(?:only|skip))?\s*\(\s*[`'"]([^`'"]+)[`'"]/gi,
    /\bit(?:\.(?:only|skip))?\s*\(\s*[`'"]([^`'"]+)[`'"]/gi,
    /\bdescribe\s*\(\s*[`'"]([^`'"]+)[`'"]/gi,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text))) titles.push(m[1].trim());
  }
  return [...new Set(titles)];
}

function inferE2eFrameworkFromFile(text = '') {
  const lower = text.toLowerCase();
  if (lower.includes('@playwright/test') || lower.includes("from 'playwright'")) return 'playwright';
  if (lower.includes('cypress') || /\bcy\./.test(text)) return 'cypress';
  if (lower.includes('webdriverio') || lower.includes('wdio')) return 'webdriverio';
  return null;
}

function walkFiles(root, { maxDepth = 8, filter } = {}) {
  const out = [];
  const walk = (dir, depth = 0) => {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (IGNORE.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isFile()) {
        const rel = path.relative(root, abs).split(path.sep).join('/');
        if (filter(rel, entry.name)) out.push({ abs, rel, name: entry.name });
      } else if (entry.isDirectory()) walk(abs, depth + 1);
    }
  };
  walk(root);
  return out;
}

function isE2eSpecPath(rel, name) {
  if (/\.cy\.[cm]?[jt]sx?$/i.test(name) || /\.e2e\.[cm]?[jt]sx?$/i.test(name)) return true;
  const inE2eTree = E2E_SEARCH_DIRS.some(
    (d) => rel === d || rel.startsWith(`${d}/`) || rel.includes(`/${d}/`)
  );
  if (!SPEC_FILE.test(name)) return false;
  return inE2eTree || /\/(e2e|playwright|cypress|integration)\//i.test(rel);
}

export function expandWorkspaceGlob(root, pattern) {
  const normalized = String(pattern).replace(/\/$/, '');
  if (!normalized.includes('*')) {
    const pkg = path.join(root, normalized, 'package.json');
    return fileExists(pkg) ? [pkg] : [];
  }
  const [base, rest] = normalized.split('*');
  const dir = path.join(root, base.replace(/\/$/, ''));
  if (!fs.existsSync(dir)) return [];
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pkg = path.join(dir, entry.name, 'package.json');
    if (fileExists(pkg)) found.push(pkg);
  }
  return found;
}

export function listWorkspacePackageJsonPaths(root) {
  const paths = new Set();
  const rootPkg = path.join(root, 'package.json');
  if (fileExists(rootPkg)) paths.add(rootPkg);

  const pnpmWs = path.join(root, 'pnpm-workspace.yaml');
  if (fileExists(pnpmWs)) {
    const text = fs.readFileSync(pnpmWs, 'utf8');
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*-\s*['"]?([^'"]+)['"]?\s*$/);
      if (m) {
        for (const p of expandWorkspaceGlob(root, m[1].trim())) paths.add(p);
      }
    }
  }

  const rootJson = readJson(rootPkg);
  const workspaces = rootJson?.workspaces;
  const patterns = Array.isArray(workspaces)
    ? workspaces
    : workspaces?.packages || [];
  for (const pattern of patterns) {
    if (typeof pattern !== 'string') continue;
    for (const p of expandWorkspaceGlob(root, pattern)) paths.add(p);
  }

  return [...paths];
}

function findE2eConfigFilesForDir(dir, relPrefix = '') {
  const found = [];
  for (const base of E2E_CONFIG_BASENAMES) {
    for (const ext of E2E_CONFIG_EXTS) {
      const name = base.startsWith('.') ? `${base}.${ext}` : `${base}.${ext}`;
      const abs = path.join(dir, name);
      if (fileExists(abs)) {
        found.push(`${relPrefix}${name}`.replace(/^\//, ''));
      }
    }
    if (base.startsWith('.')) {
      const abs = path.join(dir, base);
      if (fileExists(abs)) found.push(`${relPrefix}${base}`.replace(/^\//, ''));
    }
  }
  return found;
}

function relPackageLabel(root, pkgPath) {
  const rel = path.relative(root, pkgPath).split(path.sep).join('/');
  return rel || 'package.json';
}

export function scanE2eConfigFiles(root, packageJsonPaths = null) {
  const configs = new Set();
  const subdirs = ['', 'e2e/', 'tests/', 'test/', 'config/', 'playwright/', 'cypress/'];
  for (const sub of subdirs) {
    for (const c of findE2eConfigFilesForDir(path.join(root, sub), sub)) configs.add(c);
  }

  for (const pkgPath of packageJsonPaths || listWorkspacePackageJsonPaths(root)) {
    const pkgDir = path.dirname(pkgPath);
    const relBase = path.relative(root, pkgDir);
    const prefix = relBase && relBase !== '.' ? `${relBase.split(path.sep).join('/')}/` : '';
    if (path.resolve(pkgDir) !== path.resolve(root)) {
      for (const c of findE2eConfigFilesForDir(pkgDir, prefix)) configs.add(c);
    }
  }
  return [...configs];
}

function collectE2eDependencies(root, packageJsonPaths) {
  const hits = [];
  for (const pkgPath of packageJsonPaths) {
    const pkg = readJson(pkgPath);
    if (!pkg) continue;
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    const label = relPackageLabel(root, pkgPath);
    for (const [dep, framework] of E2E_PACKAGE_TO_FRAMEWORK) {
      if (deps[dep]) {
        hits.push({
          framework,
          package: dep,
          version: deps[dep],
          path: `${label}#${dep}`,
        });
      }
    }
  }
  return hits;
}

function collectE2eScripts(root, packageJsonPaths) {
  const hits = [];
  for (const pkgPath of packageJsonPaths) {
    const pkg = readJson(pkgPath);
    if (!pkg?.scripts) continue;
    const label = relPackageLabel(root, pkgPath);
    for (const [name, command] of Object.entries(pkg.scripts)) {
      if (E2E_SCRIPT_NAME.test(name) || /\b(playwright|cypress|wdio|testcafe)\b/i.test(String(command))) {
        hits.push({ name, command: String(command), path: `${label}#scripts.${name}` });
      }
    }
  }
  return hits;
}

export function scanE2eDetectionSignals(root) {
  const packageJsonPaths = listWorkspacePackageJsonPaths(root);
  const inventory = scanE2eSpecInventory(root);
  const dependencies = collectE2eDependencies(root, packageJsonPaths);
  const configs = scanE2eConfigFiles(root, packageJsonPaths);
  const scripts = collectE2eScripts(root, packageJsonPaths);
  const tests = inventory.specs.map((s) => s.relPath);
  const frameworks = [
    ...new Set([
      ...dependencies.map((d) => d.framework),
      ...inventory.frameworks,
    ]),
  ];
  return {
    packageJsonPaths,
    dependencies,
    configs,
    scripts,
    tests,
    inventory,
    frameworks,
  };
}

export function scanE2eSpecInventory(root) {
  const files = walkFiles(root, {
    filter: (rel, name) => isE2eSpecPath(rel, name),
  });

  const specs = files.map(({ abs, rel, name }) => {
    const text = readHead(abs);
    return {
      relPath: rel,
      fileName: name,
      titles: extractTitles(text),
      framework: inferE2eFrameworkFromFile(text),
    };
  });

  return {
    searchDirs: E2E_SEARCH_DIRS,
    specs,
    specCount: specs.length,
    frameworks: [...new Set(specs.map((s) => s.framework).filter(Boolean))],
  };
}

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'to',
  'for',
  'with',
  'user',
  'can',
  'must',
  'should',
  'feature',
  'add',
  'update',
  'fix',
  'implement',
  'using',
  'page',
  'flow',
  'test',
  'verify',
]);

export function tokenizeFeatureQuery({ contractText = '', intake = {} } = {}) {
  const raw = [intake.context || '', contractText].join('\n');
  const tokens = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  const fromPaths = [...raw.matchAll(/`([^`]+)`/g)].map((m) =>
    path.basename(m[1], path.extname(m[1])).toLowerCase()
  );
  return [...new Set([...tokens, ...fromPaths])];
}

export function scoreE2eSpecMatch(spec, tokens = []) {
  if (!tokens.length) return 0;
  const hay = [
    spec.fileName,
    spec.relPath,
    ...(spec.titles || []),
  ]
    .join(' ')
    .toLowerCase();
  let score = 0;
  for (const tok of tokens) {
    if (hay.includes(tok)) score += tok.length >= 6 ? 3 : 2;
  }
  return score;
}

export function matchE2eSpecsForFeature(inventory, query = {}) {
  const tokens = tokenizeFeatureQuery(query);
  const scored = (inventory?.specs || [])
    .map((spec) => ({ spec, score: scoreE2eSpecMatch(spec, tokens) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score);
  return {
    tokens,
    matches: scored.map((row) => ({ ...row.spec, matchScore: row.score })),
    best: scored[0]?.spec || null,
  };
}

export function listConfigFiles(root, basenames, subdirs = ['']) {
  const found = [];
  for (const sub of subdirs) {
    for (const base of basenames) {
      for (const ext of ['', '.js', '.ts', '.mjs', '.cjs', '.mts', '.cts', '.json']) {
        const rel = `${sub}${base}${ext}`;
        if (fileExists(path.join(root, rel))) found.push(rel);
      }
    }
  }
  return found;
}

export function findUnitConfigEvidence(root, pkg = null) {
  pkg = pkg || readJson(path.join(root, 'package.json')) || {};
  const configFiles = listConfigFiles(
    root,
    ['jest.config', 'vitest.config', 'vitest.workspace', 'mocha.config', '.mocharc'],
    ['', 'config/', 'tests/']
  );
  if (fs.existsSync(path.join(root, '.mocharc.json'))) configFiles.push('.mocharc.json');
  if (fs.existsSync(path.join(root, '.mocharc.yml'))) configFiles.push('.mocharc.yml');
  if (pkg.jest && typeof pkg.jest === 'object') configFiles.push('package.json#jest');
  if (pkg.mocha && typeof pkg.mocha === 'object') configFiles.push('package.json#mocha');
  return [...new Set(configFiles)];
}

export function detectUnitTestConvention(root) {
  const files = walkFiles(root, {
    maxDepth: 10,
    filter: (rel, name) => UNIT_FILE.test(name) && !E2E_SEARCH_DIRS.some((d) => rel.startsWith(`${d}/`)),
  });

  const buckets = {
    '__tests__': 0,
    'tests/unit': 0,
    'test/unit': 0,
    tests: 0,
    co_located: 0,
  };
  const extensions = { ts: 0, tsx: 0, js: 0, jsx: 0 };
  const examples = [];

  for (const { rel, name } of files) {
    if (examples.length < 8) examples.push(rel);
    if (rel.includes('/__tests__/')) buckets['__tests__'] += 1;
    else if (rel.startsWith('tests/unit/')) buckets['tests/unit'] += 1;
    else if (rel.startsWith('test/unit/')) buckets['test/unit'] += 1;
    else if (rel.startsWith('tests/')) buckets.tests += 1;
    else buckets.co_located += 1;
    const ext = name.split('.').slice(-2, -1)[0]?.toLowerCase();
    if (ext && extensions[ext] !== undefined) extensions[ext] += 1;
  }

  const preferredDir = Object.entries(buckets).sort((a, b) => b[1] - a[1])[0]?.[0] || '__tests__';
  const extension =
    Object.entries(extensions).sort((a, b) => b[1] - a[1])[0]?.[0] || 'ts';
  const namingPattern =
    files.some((f) => f.name.includes('.spec.')) && !files.some((f) => f.name.includes('.test.'))
      ? '{slug}.spec.{ext}'
      : '{slug}.test.{ext}';

  return {
    sampleCount: files.length,
    examplePaths: examples,
    preferredDir:
      preferredDir === 'co_located'
        ? '__tests__'
        : preferredDir === '__tests__'
          ? '__tests__'
          : preferredDir,
    extension,
    namingPattern,
    style: preferredDir,
  };
}

export function resolveFeatureTestGenerationPath({
  root = '',
  testCapabilities = {},
  contractText = '',
  intake = {},
} = {}) {
  const unitCap = testCapabilities.unit || {};
  const e2eCap = testCapabilities.e2e || {};
  const inventory = e2eCap.inventory || scanE2eSpecInventory(root);
  const match = matchE2eSpecsForFeature(inventory, { contractText, intake });

  if (match.best) {
    return {
      path: 'reuse_e2e',
      reason: `Matched existing E2E spec "${match.best.relPath}" (score ${match.matches[0]?.matchScore ?? '—'}; tokens: ${match.tokens.slice(0, 6).join(', ') || '—'}). Extend this file instead of creating a parallel suite.`,
      targetFile: match.best.relPath,
      matches: match.matches.slice(0, 5),
    };
  }

  const e2eOk =
    e2eCap.status === 'available' ||
    (e2eCap.framework && e2eCap.status !== 'unavailable' && (e2eCap.signals?.configs?.length || e2eCap.signals?.dependencies?.length));
  if (e2eOk && inventory.specCount > 0) {
    return {
      path: 'new_e2e',
      reason: `E2E framework ${e2eCap.framework || 'detected'} with ${inventory.specCount} existing spec(s) but no feature name match — add scenarios beside ${inventory.specs[0]?.relPath || 'e2e/'}.`,
      targetFile: null,
      matches: [],
    };
  }
  if (e2eOk && inventory.specCount === 0 && e2eCap.framework) {
    return {
      path: 'new_e2e',
      reason: `E2E available (${e2eCap.framework}): dependency/config detected but no spec files yet — create a new spec under e2e/ or tests/e2e/.`,
      targetFile: null,
      matches: [],
    };
  }

  const unitOk = unitCap.status === 'available' || unitCap.status === 'partial';
  const convention = unitCap.fileConvention || detectUnitTestConvention(root);
  const configPath = (unitCap.configPaths || findUnitConfigEvidence(root)).join(', ') || '—';

  if (unitOk && unitCap.framework) {
    return {
      path: 'unit',
      reason: `No reusable E2E match. Unit ${unitCap.framework} detected (config: ${configPath}; convention: ${convention.preferredDir}/${convention.namingPattern}).`,
      targetFile: null,
      convention,
      configPath,
    };
  }

  return {
    path: 'manual_only',
    reason: `No runnable unit/E2E automation detected. Unit gaps: ${(unitCap.gaps || []).join('; ') || 'none'}. E2E gaps: ${(e2eCap.gaps || []).join('; ') || 'none'}.`,
    targetFile: null,
  };
}

function formatSignalList(items = [], key = 'path') {
  if (!items.length) return '(none)';
  const values = items.map((row) => (typeof row === 'string' ? row : row[key])).filter(Boolean);
  return values.length ? values.join(', ') : '(none)';
}

export function formatTestDetectionReport(testCapabilities = {}, generation = null) {
  const unit = testCapabilities.unit || {};
  const e2e = testCapabilities.e2e || {};
  const inv = e2e.inventory || {};
  const sig = e2e.signals || {};
  const e2eHeadline =
    e2e.framework && e2e.status !== 'unavailable'
      ? `E2E available (${e2e.framework.charAt(0).toUpperCase() + e2e.framework.slice(1)})`
      : `E2E: **${e2e.status}**`;
  const lines = [
    '## Test infrastructure detection',
    '',
    `Unit: **${unit.status}** | framework: **${unit.framework || '—'}** | config: ${(unit.configPaths || []).join(', ') || '—'}`,
    `Unit convention: ${unit.fileConvention?.preferredDir || '—'}/${unit.fileConvention?.namingPattern || '—'} (${unit.fileConvention?.sampleCount ?? 0} sample file(s))`,
    `${e2eHeadline} | status: **${e2e.status}** | specs: **${inv.specCount ?? e2e.specFileCount ?? 0}**`,
    '',
    'E2E signals:',
    `- dependencies: ${formatSignalList(sig.dependencies)}`,
    `- configs: ${formatSignalList(sig.configs)}`,
    `- test files: ${formatSignalList(sig.tests)}`,
    `- scripts: ${formatSignalList(sig.scripts)}`,
  ];
  if (e2e.gaps?.length) lines.push(`E2E gaps: ${e2e.gaps.join('; ')}`);
  if (generation) {
    lines.push('', `Generation path: **${generation.path}** — ${generation.reason}`);
    if (generation.targetFile) lines.push(`Reuse target: \`${generation.targetFile}\``);
  }
  return lines.join('\n');
}