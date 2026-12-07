import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectTestCapabilities, CAPABILITY_STATUS } from './testCapabilities.js';
import {
  listWorkspacePackageJsonPaths,
  matchE2eSpecsForFeature,
  resolveFeatureTestGenerationPath,
  scanE2eDetectionSignals,
  scanE2eSpecInventory,
} from './testRepoScan.js';
import { generateUnitTestFromScenario } from './unitTestGeneration.js';
import { generateE2eTestFromScenario } from './e2eCapability.js';

function makeDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'eos-scan-'));
}

test('scanE2eSpecInventory finds specs under e2e/ and extracts titles', () => {
  const dir = makeDir();
  fs.mkdirSync(path.join(dir, 'e2e'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'e2e', 'darkmode.spec.ts'),
    `import { test } from '@playwright/test';\ntest('user toggles dark mode', () => {});\n`
  );
  const inv = scanE2eSpecInventory(dir);
  assert.equal(inv.specCount, 1);
  assert.equal(inv.specs[0].framework, 'playwright');
  assert.ok(inv.specs[0].titles.some((t) => /dark mode/i.test(t)));
});

test('jest detected from package.json#jest without jest.config file', () => {
  const dir = makeDir();
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      scripts: { test: 'jest' },
      devDependencies: { jest: '29.0.0' },
      jest: { testMatch: ['**/__tests__/**/*.test.js'] },
    })
  );
  fs.mkdirSync(path.join(dir, '__tests__'), { recursive: true });
  fs.writeFileSync(path.join(dir, '__tests__', 'sample.test.js'), 'test("x", () => {});\n');
  const caps = detectTestCapabilities(dir);
  assert.equal(caps.unit.framework, 'jest');
  assert.equal(caps.unit.status, CAPABILITY_STATUS.AVAILABLE);
  assert.ok(caps.unit.configPaths.some((p) => p.includes('package.json#jest')));
});

test('scanE2eDetectionSignals lists four signal groups with paths', () => {
  const dir = makeDir();
  fs.mkdirSync(path.join(dir, 'e2e'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'e2e', 'smoke.spec.ts'), `import { test } from '@playwright/test';\ntest('smoke', () => {});\n`);
  fs.writeFileSync(path.join(dir, 'playwright.config.ts'), 'export default {}');
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      devDependencies: { '@playwright/test': '1.49.0' },
      scripts: { 'test:e2e': 'playwright test' },
    })
  );
  const sig = scanE2eDetectionSignals(dir);
  assert.ok(sig.dependencies.length >= 1);
  assert.ok(sig.configs.some((c) => c.includes('playwright.config')));
  assert.ok(sig.tests.some((t) => t.includes('smoke.spec.ts')));
  assert.ok(sig.scripts.some((s) => s.name === 'test:e2e'));
});

test('listWorkspacePackageJsonPaths includes pnpm workspace packages', () => {
  const dir = makeDir();
  fs.mkdirSync(path.join(dir, 'packages', 'ui'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'root' }));
  fs.writeFileSync(path.join(dir, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
  fs.writeFileSync(path.join(dir, 'packages', 'ui', 'package.json'), JSON.stringify({ name: 'ui' }));
  const paths = listWorkspacePackageJsonPaths(dir);
  assert.equal(paths.length, 2);
  assert.ok(paths.some((p) => p.endsWith('packages/ui/package.json')));
});

test('e2e available when specs exist with playwright dependency even without test:e2e script', () => {
  const dir = makeDir();
  fs.mkdirSync(path.join(dir, 'tests/e2e'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'tests/e2e', 'login.spec.ts'),
    `import { test } from '@playwright/test';\ntest('login flow', () => {});\n`
  );
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ devDependencies: { '@playwright/test': '1.49.0' } })
  );
  const caps = detectTestCapabilities(dir);
  assert.equal(caps.e2e.status, CAPABILITY_STATUS.AVAILABLE);
  assert.ok(caps.e2e.specFileCount >= 1);
  assert.match(caps.detectionReport, /specs:/i);
});

test('resolveFeatureTestGenerationPath prefers reuse when feature tokens match a spec', () => {
  const dir = makeDir();
  fs.mkdirSync(path.join(dir, 'e2e'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'e2e', 'settings-darkmode.spec.ts'),
    `import { test } from '@playwright/test';\ntest('dark mode toggle', () => {});\n`
  );
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ devDependencies: { '@playwright/test': '1.49.0' }, scripts: { 'test:e2e': 'playwright test' } })
  );
  const caps = detectTestCapabilities(dir, null, {
    contractText: '## Acceptance criteria\n- Add dark mode toggle to settings page\n',
    intake: { context: 'dark mode settings' },
  });
  assert.equal(caps.generationPath.path, 'reuse_e2e');
  assert.match(caps.generationPath.targetFile, /darkmode/i);
  const ext = generateE2eTestFromScenario({
    scenario: { scenarioId: 'AC1-E01', description: 'dark mode' },
    testCapabilities: caps,
    existingSpec: matchE2eSpecsForFeature(caps.e2e.inventory, {
      contractText: 'dark mode settings',
    }).best,
  });
  assert.equal(ext.generationMode, 'reuse_extend');
  assert.match(ext.file, /darkmode/i);
});

test('unit generator follows detected __tests__ convention', () => {
  const dir = makeDir();
  fs.mkdirSync(path.join(dir, 'src', '__tests__'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', '__tests__', 'foo.test.ts'), 'test("a", () => {});\n');
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ scripts: { test: 'jest' }, devDependencies: { jest: '29.0.0' }, jest: {} })
  );
  const caps = detectTestCapabilities(dir);
  const gen = generateUnitTestFromScenario({
    root: dir,
    scenario: { scenarioId: 'AC1-T01', description: 'happy path' },
    testCapabilities: caps,
    sourceFile: 'src/foo.ts',
  });
  assert.equal(gen.framework, 'jest');
  assert.match(gen.file, /__tests__/);
  assert.ok(gen.configPath.includes('package.json#jest'));
});