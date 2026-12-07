import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mkFrontendRepo, runEos, loadState, gitInit } from './helpers/eosCli.js';
import { eosDir } from '../src/paths.js';
import {
  applyContinueInput,
  canLeaveImplementForVerify,
  initFeatureSession,
} from '../src/featureLifecycle.js';

function parityJson(repo, allY = true) {
  const p = path.join(repo, '.engineering-os', 'parity.json');
  fs.writeFileSync(
    p,
    JSON.stringify({
      components: [
        {
          component: 'Settings',
          figma_node_id: '10:20',
          matched: allY ? 'Y' : 'N',
          diff: allY ? '—' : 'colors: token mismatch',
          fix_applied: '—',
          figma_screenshot: 'figma.png',
          build_screenshot: 'build.png',
        },
      ],
    })
  );
  return p;
}

function bootstrapUiFeature(repo) {
  runEos(repo, ['init']);
  gitInit(repo);
  fs.mkdirSync(path.join(eosDir(repo), 'integrations'), { recursive: true });
  fs.writeFileSync(
    path.join(eosDir(repo), 'integrations', 'figma-discovery.json'),
    JSON.stringify({
      url: 'https://www.figma.com/design/abc/App?node-id=10-20',
      components: [{ name: 'Settings', figma_node_id: '10:20', code_path: 'src/pages/Settings.tsx' }],
      screens: ['Settings'],
      discovery: { complete: true, source: 'test' },
    })
  );
  const figmaUrl = 'https://www.figma.com/design/abc/App?node-id=10-20';
  runEos(repo, ['feature', '--figma', figmaUrl, '--context', 'Add dark mode toggle on settings page UI']);
  const state = loadState(repo);
  const run = state.active_run;
  const impactPath = path.join(run.artifacts_dir, 'feature-impact.md');
  if (fs.existsSync(impactPath)) {
    fs.writeFileSync(
      impactPath,
      `${fs.readFileSync(impactPath, 'utf8')}\n\n## Components\n\n- \`src/pages/Settings.tsx\`\n`
    );
  }
  return { state, run };
}

test('workflow blocks verify without figma parity on UI feature', () => {
  const repo = mkFrontendRepo();
  const { state, run } = bootstrapUiFeature(repo);
  initFeatureSession(run);
  run.current_phase = 'implement';
  run.implementation_entered_at = new Date().toISOString();
  run.feature_session.implementation.summary = 'Implemented UI';
  run.feature_session.implementation.tests_created = ['src/__tests__/x.test.js'];
  const gate = canLeaveImplementForVerify(run, { root: repo, state });
  assert.equal(gate.ok, false);
  assert.match(gate.reason, /Figma parity/i);
  const ingest = runEos(repo, ['intel', 'figma-parity', '--from-json', parityJson(repo, false)]);
  assert.equal(ingest.code, 0);
  const blockConfirm = applyContinueInput(
    run,
    { confirm: 'figma-parity' },
    { root: repo, state: loadState(repo) }
  );
  assert.equal(blockConfirm.ok, false);
  const ingestOk = runEos(repo, ['intel', 'figma-parity', '--from-json', parityJson(repo, true)]);
  assert.equal(ingestOk.code, 0);
  const after = loadState(repo).active_run;
  assert.equal(after.feature_session.figma_parity.all_matched, true);
  run.current_phase = 'implement';
  run.implementation_entered_at = new Date().toISOString();
  run.feature_session.implementation.summary = 'Implemented UI';
  const leave = canLeaveImplementForVerify(run, { root: repo, state: loadState(repo) });
  assert.equal(leave.ok, false);
  assert.match(leave.reason, /static analysis|Figma parity/i);
});