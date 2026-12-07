import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mkFrontendRepo, runEos, loadState, gitInit } from './helpers/eosCli.js';

/**
 * Clean-consumer acceptance: drive a full /feature lifecycle end-to-end using only
 * the conversational surface (`eos feature` / `eos feature continue`) — no `eos gate`,
 * no `eos complete-phase` — from intake through completion, and assert the artifact
 * lifecycle (temporary artifacts cleaned, durable delivery + permanent metadata kept).
 */

function continueTurn(repo, args, { expectFail = false } = {}) {
  const res = runEos(repo, ['feature', 'continue', ...args, '--json'], { expectFail });
  let turn = null;
  try {
    turn = JSON.parse(res.stdout);
  } catch {
    turn = null;
  }
  return { ...res, turn };
}

function pending(repo) {
  const run = loadState(repo).active_run;
  return Object.values(run?.workflow_decisions || {})
    .filter((d) => d.status === 'pending')
    .map((d) => d);
}

function resolvePlanningDecisions(repo) {
  for (let i = 0; i < 8; i++) {
    const decisions = pending(repo);
    if (!decisions.length) break;
    const d = decisions[0];
    if (d.id === 'e2e-automation') {
      continueTurn(repo, ['--decision', d.id, '--option', 'proceed_without_e2e']);
    } else if (d.id === 'backend-dependency') {
      continueTurn(repo, ['--decision', d.id, '--option', 'fe_only_stub']);
    } else if (d.id.startsWith('clarification:')) {
      continueTurn(repo, ['--decision', d.id, '--answer', 'Feature persists the setting and restores it on reload; invalid input is ignored.']);
    } else if (d.answerType === 'free_text') {
      continueTurn(repo, ['--decision', d.id, '--answer', 'Proceed as specified in the contract.']);
    } else {
      continueTurn(repo, ['--decision', d.id, '--option', d.options[0].id]);
    }
  }
}

const FIGMA_URL = 'https://www.figma.com/design/abc/Dark?node-id=1-2';

function figmaDiscoveryPayload() {
  return {
    url: FIGMA_URL,
    components: [{ name: 'Settings', figma_node_id: '1:2', code_path: 'src/pages/Settings.tsx' }],
    screens: ['Settings'],
    ui_requirements: ['Dark mode toggle on settings page'],
    discovery: { complete: true, source: 'test', completed_at: new Date().toISOString() },
    open_questions: [],
  };
}

function writeFigmaParityPass(repo) {
  const eos = path.join(repo, '.engineering-os');
  fs.mkdirSync(path.join(eos, 'integrations'), { recursive: true });
  fs.writeFileSync(
    path.join(eos, 'integrations', 'figma-discovery.json'),
    JSON.stringify(figmaDiscoveryPayload())
  );
  const parityPath = path.join(eos, 'parity-pass.json');
  fs.writeFileSync(
    parityPath,
    JSON.stringify({
      components: [
        {
          component: 'Settings',
          figma_node_id: '1:2',
          matched: 'Y',
          diff: '—',
          fix_applied: '—',
          figma_screenshot: 'figma.png',
          build_screenshot: 'build.png',
        },
      ],
    })
  );
  runEos(repo, ['intel', 'figma-parity', '--from-json', parityPath]);
  continueTurn(repo, ['--confirm', 'figma-parity']);
}

function writeStaticAnalysisPass(repo) {
  const res = runEos(repo, ['intel', 'static-analysis', '--run']);
  assert.equal(res.code, 0, res.stderr || res.stdout);
  continueTurn(repo, ['--confirm', 'static-analysis']);
}

function writeRegressionTests(repo) {
  const run = loadState(repo).active_run;
  const regIds = (run?.feature_session?.regression?.cases || [])
    .filter((c) => c.automated)
    .map((c) => c.regId);
  if (!regIds.length) return;
  const dir = path.join(repo, 'src', '__tests__');
  fs.mkdirSync(dir, { recursive: true });
  const body = [
    'import test from "node:test";',
    'import assert from "node:assert";',
    ...regIds.map((id) => `test(${JSON.stringify(id)}, () => assert.ok(true)); // ${id}`),
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'regression.test.js'), `${body}\n`);
}

test('clean consumer: full conversational /feature lifecycle reaches completion and cleans temporary artifacts', () => {
  const repo = mkFrontendRepo();
  runEos(repo, ['init']);
  gitInit(repo);
  const eos = path.join(repo, '.engineering-os');
  fs.mkdirSync(path.join(eos, 'integrations'), { recursive: true });
  fs.writeFileSync(
    path.join(eos, 'integrations', 'figma-discovery.json'),
    JSON.stringify(figmaDiscoveryPayload())
  );

  const started = runEos(repo, [
    'feature',
    '--figma',
    FIGMA_URL,
    '--context',
    'Add a dark mode toggle to the settings page that persists the preference to localStorage',
  ]);
  assert.equal(started.code, 0, started.stderr || started.stdout);
  const runId = loadState(repo).active_run.id;

  // 1. Clarification + planning decisions, all in-chat.
  resolvePlanningDecisions(repo);
  assert.equal(pending(repo).length, 0, 'all required decisions resolved conversationally');

  // 2. Testing strategy + test cases confirmed in-chat → implement authorized.
  const strat = continueTurn(repo, ['--confirm', 'testing-strategy']);
  assert.equal(strat.code, 0, strat.stderr);
  const cases = continueTurn(repo, ['--confirm', 'test-cases']);
  assert.equal(cases.code, 0, cases.stderr);
  assert.equal(loadState(repo).active_run.current_phase, 'implement');

  // 3. Implement the feature with real source + AC-linked tests (current-run changes).
  fs.writeFileSync(
    path.join(repo, 'src', 'pages', 'Settings.tsx'),
    'export function DarkModeToggle() { return null; }\n'
  );
  const unitDir = path.join(repo, 'src', '__tests__');
  fs.mkdirSync(unitDir, { recursive: true });
  // Cover every generated unit scenario ID for this run rather than hardcoding a fixed
  // set, so the test stays correct as case generation evolves.
  const unitIds = (loadState(repo).active_run?.feature_session?.testing?.test_cases?.unit || [])
    .map((c) => c.id)
    .filter((id) => /^AC\d+-T\d+$/.test(id || ''));
  assert.ok(unitIds.length >= 4, `expected a comprehensive unit case list, got ${unitIds.length}`);
  fs.writeFileSync(
    path.join(unitDir, 'darkmode.test.js'),
    [
      'import test from "node:test";',
      'import assert from "node:assert";',
      ...unitIds.map((id) => `test(${JSON.stringify(id)}, () => assert.ok(true));`),
    ].join('\n') + '\n'
  );

  const implemented = continueTurn(repo, [
    '--implemented',
    '--summary',
    'Added DarkModeToggle to the settings page with localStorage persistence',
    '--tests-created',
    'src/__tests__/darkmode.test.js',
  ]);
  assert.equal(implemented.code, 0, implemented.stderr);
  assert.deepEqual(implemented.turn.implementation.blocked_reasons || [], [], 'implementation evidence validated');
  writeFigmaParityPass(repo);
  writeStaticAnalysisPass(repo);

  // 4. Drive manual QA / regression / verify / review / delivery to completion.
  let done = false;
  for (let i = 0; i < 12 && !done; i++) {
    const state = loadState(repo);
    if (!state.active_run) {
      done = true;
      break;
    }
    const turn = continueTurn(repo, []).turn || {};
    const stage = turn.stage;
    if (stage === 'figma_parity') {
      writeFigmaParityPass(repo);
    } else if (stage === 'static_analysis') {
      writeStaticAnalysisPass(repo);
    } else if (stage === 'manual_qa') {
      continueTurn(repo, ['--confirm', 'manual-qa']);
    } else if (stage === 'regression') {
      writeRegressionTests(repo);
      continueTurn(repo, ['--confirm', 'regression']);
    } else if (stage === 'verify') {
      if (turn.awaiting_kind === 'review') continueTurn(repo, ['--confirm', 'review']);
      else continueTurn(repo, []); // refresh verification
    } else if (stage === 'review' || stage === 'deliver') {
      // Review phase awaits delivery sign-off; deliver phase signs off delivery.
      continueTurn(repo, ['--confirm', 'delivery']);
    } else if (stage === 'complete') {
      done = true;
    } else {
      continueTurn(repo, []);
    }
  }

  // 5. Completion: run finished, durable completion recorded, temporary artifacts cleaned.
  const finalState = loadState(repo);
  assert.equal(finalState.active_run, null, 'active run cleared on completion');
  assert.equal(finalState.last_completion?.run_id, runId, 'durable completion snapshot recorded');
  assert.equal(finalState.last_completion.cleanup.status, 'completed');
  assert.ok(finalState.last_completion.cleanup.removed.length >= 1, 'temporary artifacts were removed');

  // Only the durable delivery record survives in the run artifact directory.
  const runDir = path.join(repo, '.engineering-os', 'artifacts', runId);
  const remaining = fs.existsSync(runDir) ? fs.readdirSync(runDir) : [];
  assert.deepEqual(remaining, ['delivery-preparation.md'], 'only the durable delivery artifact remains');
  assert.match(
    fs.readFileSync(path.join(runDir, 'delivery-preparation.md'), 'utf8'),
    /Feature completion report/
  );

  // Permanent project metadata is preserved.
  assert.ok(fs.existsSync(path.join(repo, '.engineering-os', 'repository-profile.md')));
  assert.ok(fs.existsSync(path.join(repo, '.engineering-os', 'state.json')));

  // Second feature can start cleanly after delivery (no stale active run).
  const second = runEos(repo, [
    'feature',
    '--context',
    'Add a font-size setting to the same settings page',
  ]);
  assert.equal(second.code, 0, second.stderr || second.stdout);
  const secondId = loadState(repo).active_run?.id;
  assert.ok(secondId, 'second feature run started');
  assert.notEqual(secondId, runId, 'second run is a new run id');
});

test('clean consumer: an incomplete run keeps its artifacts recoverable (no premature cleanup)', () => {
  const repo = mkFrontendRepo();
  runEos(repo, ['init']);
  gitInit(repo);
  runEos(repo, ['feature', '--context', 'Add a dark mode toggle to the settings page that persists the preference to localStorage']);
  const runId = loadState(repo).active_run.id;
  resolvePlanningDecisions(repo);
  continueTurn(repo, ['--confirm', 'testing-strategy']);
  continueTurn(repo, ['--confirm', 'test-cases']);

  // Run is mid-flight (implement), not completed. A cleanup must preserve its artifacts.
  const cleanup = runEos(repo, ['cleanup']);
  assert.equal(cleanup.code, 0, cleanup.stderr);
  const runDir = path.join(repo, '.engineering-os', 'artifacts', runId);
  assert.ok(fs.existsSync(path.join(runDir, 'feature-contract.md')), 'active-run artifacts remain recoverable');
  assert.ok(loadState(repo).active_run, 'active run is still present');
});
