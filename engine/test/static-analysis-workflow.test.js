import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mkFrontendRepo, runEos, loadState, gitInit } from './helpers/eosCli.js';
import {
  applyContinueInput,
  canLeaveImplementForVerify,
  initFeatureSession,
  staticAnalysisPending,
  syncStaticAnalysisSession,
} from '../src/featureLifecycle.js';
import { warningsNeedingDecision } from '../src/integrations/staticAnalysisGate.js';
import { eosDir } from '../src/paths.js';
import { artifactPath } from '../src/artifacts.js';

function saveRepoState(repo, state) {
  fs.writeFileSync(
    path.join(repo, '.engineering-os', 'state.json'),
    `${JSON.stringify(state, null, 2)}\n`
  );
}

function touchImplement(state) {
  const run = state.active_run;
  run.current_phase = 'implement';
  run.implementation_entered_at = run.implementation_entered_at || new Date().toISOString();
  initFeatureSession(run);
  run.feature_session.implementation.summary = 'Done';
  return state;
}

function markImplement(repo) {
  const state = touchImplement(loadState(repo));
  saveRepoState(repo, state);
  return loadState(repo);
}

test('static analysis gate blocks confirm on errors and requires warning decision', () => {
  const repo = mkFrontendRepo();
  runEos(repo, ['init']);
  gitInit(repo);
  const pkgPath = path.join(repo, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const lintFail = `console.error('x.ts:1:1 error e1 msg'); process.exit(1);`;
  const tsFail = `console.error('x.ts(1,1): error TS1: type'); process.exit(1);`;
  const warnOnly = `console.log('x.ts:1:1 warning w1 warn'); process.exit(0);`;
  pkg.scripts = {
    ...pkg.scripts,
    lint: `node -e ${JSON.stringify(lintFail)}`,
    typecheck: `node -e ${JSON.stringify(tsFail)}`,
  };
  fs.writeFileSync(pkgPath, JSON.stringify(pkg));
  fs.writeFileSync(path.join(repo, 'tsconfig.json'), '{}');

  runEos(repo, ['feature', '--context', 'Backend-only config change']);
  let state = markImplement(repo);
  const run = state.active_run;
  run.feature_session.figma_parity = {
    required: false,
    status: 'not_required',
    confirmed: true,
    stale: false,
    all_matched: true,
  };
  syncStaticAnalysisSession(repo, state, run, run.feature_session);
  assert.equal(staticAnalysisPending(run.feature_session), true);

  const runRes = runEos(repo, ['intel', 'static-analysis', '--run'], { expectFail: true });
  assert.notEqual(runRes.code, 0);

  const blockConfirm = applyContinueInput(
    run,
    { confirm: 'static-analysis' },
    { root: repo, state: loadState(repo) }
  );
  assert.equal(blockConfirm.ok, false);

  pkg.scripts.lint = `node -e ${JSON.stringify(warnOnly)}`;
  pkg.scripts.typecheck = 'node -e "process.exit(0)"';
  fs.writeFileSync(pkgPath, JSON.stringify(pkg));
  runEos(repo, ['intel', 'static-analysis', '--run']);

  state = markImplement(repo);
  state.active_run.feature_session.figma_parity = {
    required: false,
    status: 'not_required',
    confirmed: true,
    stale: false,
    all_matched: true,
  };
  syncStaticAnalysisSession(repo, state, state.active_run, state.active_run.feature_session);
  assert.equal(state.active_run.feature_session.static_analysis.status, 'warnings_pending');

  const stillBlock = applyContinueInput(
    state.active_run,
    { confirm: 'static-analysis' },
    { root: repo, state }
  );
  assert.equal(stillBlock.ok, false);

  const lastJson = JSON.parse(
    fs.readFileSync(path.join(eosDir(repo), 'integrations', 'static-analysis-last.json'), 'utf8')
  );
  const lastJson2 = JSON.parse(
    fs.readFileSync(path.join(eosDir(repo), 'integrations', 'static-analysis-last.json'), 'utf8')
  );
  const pendingWarn = warningsNeedingDecision(lastJson2, {});
  assert.ok(pendingWarn.length >= 1);
  state = touchImplement(loadState(repo));
  for (const w of pendingWarn) {
    applyContinueInput(
      state.active_run,
      { staticWarningId: w.id, staticWarningAction: 'accept', staticWarningReason: 'intentional' },
      { root: repo, state }
    );
    saveRepoState(repo, state);
    state = loadState(repo);
    touchImplement(state);
  }
  state.active_run.feature_session.figma_parity = {
    required: false,
    status: 'not_required',
    confirmed: true,
    stale: false,
    all_matched: true,
  };
  saveRepoState(repo, state);
  const okConfirm = applyContinueInput(
    state.active_run,
    { confirm: 'static-analysis' },
    { root: repo, state }
  );
  assert.equal(okConfirm.ok, true, okConfirm.error);
  const art = artifactPath(loadState(repo).active_run.artifacts_dir, 'static-analysis-report');
  assert.ok(fs.existsSync(art));
  assert.match(fs.readFileSync(art, 'utf8'), /Static analysis report/);
});

test('clean static analysis run allows workflow leave', () => {
  const repo = mkFrontendRepo();
  runEos(repo, ['init']);
  gitInit(repo);
  runEos(repo, ['feature', '--context', 'Small change']);
  let state = markImplement(repo);
  state.active_run.feature_session.figma_parity = {
    required: false,
    status: 'not_required',
    confirmed: true,
    stale: false,
    all_matched: true,
  };
  runEos(repo, ['intel', 'static-analysis', '--run']);
  state = touchImplement(loadState(repo));
  state.active_run.feature_session.figma_parity = {
    required: false,
    status: 'not_required',
    confirmed: true,
    stale: false,
    all_matched: true,
  };
  saveRepoState(repo, state);
  const confirm = applyContinueInput(state.active_run, { confirm: 'static-analysis' }, { root: repo, state });
  assert.equal(confirm.ok, true, confirm.error);
  assert.equal(state.active_run.feature_session.static_analysis.confirmed, true);
  assert.ok(!staticAnalysisPending(state.active_run.feature_session));
});