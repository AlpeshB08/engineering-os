import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectStaticAnalysisChecks,
  parseCheckOutput,
  runStaticAnalysisChecks,
  staticAnalysisGateReady,
  warningsNeedingDecision,
} from './staticAnalysisGate.js';

test('detectStaticAnalysisChecks lists SKIPPED rows for missing tools', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eos-sa-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: {} }));
  const { checks } = detectStaticAnalysisChecks(dir);
  assert.ok(checks.some((c) => c.id === 'lint' && c.command === null));
  assert.ok(checks.every((c) => c.notes || c.command));
});

test('parseCheckOutput extracts tsc errors and eslint warnings', () => {
  const tsc = parseCheckOutput('typecheck', 'src/a.ts(10,2): error TS2345: bad assign\n', 1);
  assert.equal(tsc[0].severity, 'error');
  assert.equal(tsc[0].rule, 'TS2345');
  const warn = parseCheckOutput('lint', 'src/b.ts\n1:1 warning no-console Use console\n', 0);
  assert.equal(warn[0].severity, 'warning');
});

test('gate blocks errors and pending warnings', () => {
  const report = {
    checks: [{ status: 'PASS', findings: [] }],
    summary: { totalErrors: 0, totalWarnings: 1 },
  };
  report.checks[0].findings = [
    { id: 'lint|f|1|r', severity: 'warning', file: 'f', line: 1, rule: 'r', message: 'm' },
  ];
  assert.equal(staticAnalysisGateReady(report, { static_analysis: {} }).ok, false);
  const session = {
    static_analysis: { warning_decisions: { 'lint|f|1|r': { action: 'accept', reason: 'ok' } } },
  };
  assert.equal(staticAnalysisGateReady(report, session).ok, true);
  assert.equal(warningsNeedingDecision(report, {}).length, 1);
});

test('runStaticAnalysisChecks fails on lint and typecheck scripts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eos-sa-fail-'));
  const lintScript = `console.error('err.ts:1:1 error rule-x lint failed'); process.exit(1);`;
  const tsScript = `console.error('bad.ts(2,3): error TS9999: type bad'); process.exit(1);`;
  const warnScript = `console.log('warn.ts:1:1 warning rule-w warn only'); process.exit(0);`;
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name: 'fail-app',
      devDependencies: { typescript: '5.0.0', eslint: '9.0.0' },
      scripts: {
        lint: `node -e ${JSON.stringify(lintScript)}`,
        typecheck: `node -e ${JSON.stringify(tsScript)}`,
        format: `node -e ${JSON.stringify(warnScript)}`,
      },
    })
  );
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{}');
  fs.writeFileSync(path.join(dir, 'eslint.config.js'), 'export default []');
  const report = runStaticAnalysisChecks(dir);
  assert.ok(report.summary.totalErrors >= 2);
  assert.ok(report.checks.some((c) => c.status === 'FAIL'));
});