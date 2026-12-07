import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectFigmaParitySource,
  detectFigmaMcpConfigured,
  figmaNodeIdFromUrl,
  ingestFigmaParityFromJson,
  isUiFeature,
  listComponentsInScope,
  renderParityReportMarkdown,
  validateParityReportSchema,
} from './figmaParity.js';
import { eosDir } from '../paths.js';
import { artifactPath } from '../artifacts.js';

function dir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'eos-fp-'));
}

test('figmaNodeIdFromUrl converts node-id query to colon form', () => {
  assert.equal(
    figmaNodeIdFromUrl('https://www.figma.com/design/abc/x?node-id=12-34'),
    '12:34'
  );
});

test('detectFigmaParitySource: link only', () => {
  const root = dir();
  const state = {
    feature_intake: {
      figma: { url: 'https://www.figma.com/design/x/y?node-id=1-2' },
    },
  };
  const s = detectFigmaParitySource(root, state);
  assert.equal(s.mode, 'link');
  assert.ok(s.linkHasNodeId);
});

test('detectFigmaParitySource: mcp only', () => {
  const root = dir();
  fs.mkdirSync(path.join(root, '.cursor'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.cursor', 'mcp.json'),
    JSON.stringify({ mcpServers: { figma: { url: 'http://127.0.0.1' } } })
  );
  assert.ok(detectFigmaMcpConfigured(root).configured);
  const s = detectFigmaParitySource(root, { feature_intake: {} });
  assert.equal(s.mode, 'mcp');
  assert.equal(s.blockReason, null);
});

test('detectFigmaParitySource: both present', () => {
  const root = dir();
  fs.mkdirSync(path.join(root, '.cursor'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.cursor', 'mcp.json'),
    JSON.stringify({ mcpServers: { figma: {} } })
  );
  const state = {
    feature_intake: { figma: { url: 'https://figma.com/design/a/b?node-id=9-9' } },
  };
  assert.equal(detectFigmaParitySource(root, state).mode, 'both');
});

test('detectFigmaParitySource: neither blocks UI completion', () => {
  const root = dir();
  const s = detectFigmaParitySource(root, { feature_intake: { context: 'UI toggle' } });
  assert.equal(s.mode, 'none');
  assert.ok(s.blockReason);
});

test('parity ingest produces stable table and gates on N', () => {
  const root = dir();
  const runId = 'feature-development-test';
  const artifactsDir = path.join(eosDir(root), 'artifacts', runId);
  fs.mkdirSync(artifactsDir, { recursive: true });
  fs.mkdirSync(path.join(eosDir(root), 'integrations'), { recursive: true });
  fs.writeFileSync(
    path.join(artifactsDir, 'feature-impact.md'),
    '# Impact\n\n## Components\n\n- `src/Settings.tsx`\n'
  );
  fs.writeFileSync(
    path.join(artifactsDir, 'feature-contract.md'),
    '# Contract\n\n## Acceptance Criteria\n\n1. User can toggle dark mode on settings screen\n'
  );
  fs.writeFileSync(
    path.join(eosDir(root), 'integrations', 'figma-discovery.json'),
    JSON.stringify({
      url: 'https://figma.com/design/a/b?node-id=1-1',
      components: [{ name: 'Settings', figma_node_id: '1:1', code_path: 'src/Settings.tsx' }],
      discovery: { complete: true },
    })
  );
  const run = { id: runId, artifacts_dir: artifactsDir };
  const state = { feature_intake: { figma: { url: 'https://figma.com/design/a/b?node-id=1-1' } } };

  const passJson = path.join(root, 'parity-pass.json');
  fs.writeFileSync(
    passJson,
    JSON.stringify({
      components: [
        {
          component: 'Settings',
          figma_node_id: '1:1',
          matched: 'Y',
          diff: '—',
          fix_applied: '—',
          figma_screenshot: 'artifacts/figma-settings.png',
          build_screenshot: 'artifacts/build-settings.png',
        },
      ],
    })
  );
  const pass = ingestFigmaParityFromJson(root, run, passJson, state);
  assert.equal(pass.ok, true);
  assert.equal(pass.all_matched, true);
  const md = fs.readFileSync(artifactPath(artifactsDir, 'figma-parity-report'), 'utf8');
  assert.match(md, /\| Settings \| 1:1 \| Y \|/);
  assert.match(md, /\*\*All matched:\*\* yes/);

  const failJson = path.join(root, 'parity-fail.json');
  fs.writeFileSync(
    failJson,
    JSON.stringify({
      components: [
        {
          component: 'Settings',
          figma_node_id: '1:1',
          matched: 'N',
          diff: 'typography: 14px vs 16px',
          fix_applied: 'pending',
          figma_screenshot: 'a.png',
          build_screenshot: 'b.png',
        },
      ],
    })
  );
  const fail = ingestFigmaParityFromJson(root, run, failJson, state);
  assert.equal(fail.all_matched, false);
  assert.match(renderParityReportMarkdown(fail.report), /\*\*All matched:\*\* no/);
});

test('validateParityReportSchema rejects unresolved scope components', () => {
  const scope = [{ name: 'MissingNode', figma_node_id: null }];
  const v = validateParityReportSchema({ components: [] }, scope);
  assert.equal(v.ok, false);
  assert.ok(v.unresolved.includes('MissingNode'));
});

test('isUiFeature true when figma intake or component impact', () => {
  const root = dir();
  const runId = 'r-ui';
  const artifactsDir = path.join(eosDir(root), 'artifacts', runId);
  fs.mkdirSync(artifactsDir, { recursive: true });
  fs.writeFileSync(path.join(artifactsDir, 'feature-impact.md'), '## Components\n\n- `src/Button.tsx`\n');
  const run = { artifacts_dir: artifactsDir };
  assert.equal(isUiFeature({ feature_intake: {} }, run, '', root), true);
  const scope = listComponentsInScope({ root, state: {}, run });
  assert.ok(scope.some((c) => c.name === 'Button'));
});