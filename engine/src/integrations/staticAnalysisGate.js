/**
 * Lint / type / static analysis gate — detect, run, parse, report, warn decisions.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { artifactPath } from '../artifacts.js';
import { detectCapabilities, detectPackageManager } from '../detect.js';
import { fileExists, eosDir } from '../paths.js';

export function readPackageJson(root) {
  const p = path.join(root, 'package.json');
  if (!fileExists(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

function hasBiomeConfig(root) {
  return fileExists(path.join(root, 'biome.json')) || fileExists(path.join(root, 'biome.jsonc'));
}

function pushCheck(checks, row) {
  checks.push({
    id: row.id,
    name: row.name,
    command: row.command ?? null,
    notes: row.notes || '',
    configured: row.configured !== false,
  });
}

/**
 * Enumerate static-analysis checks for the repo. Missing commands are explicit SKIPPED rows.
 */
export function detectStaticAnalysisChecks(root, capabilities = null) {
  const caps = capabilities || detectCapabilities(root);
  const pkg = readPackageJson(root);
  const scripts = pkg?.scripts || {};
  const pm = detectPackageManager(root, caps);
  const run = (script) => `${pm} run ${script}`;
  const checks = [];

  const lintScript = scripts.lint;
  if (lintScript) {
    pushCheck(checks, { id: 'lint', name: 'Linter', command: run('lint') });
  } else if (caps.lint?.present) {
    pushCheck(checks, {
      id: 'lint',
      name: 'Linter',
      command: `${pm} exec eslint . --max-warnings 0`,
    });
  } else if (hasBiomeConfig(root) || pkg?.devDependencies?.['@biomejs/biome']) {
    pushCheck(checks, {
      id: 'lint',
      name: 'Linter',
      command: scripts['lint:biome'] ? run('lint:biome') : `${pm} exec biome lint .`,
    });
  } else {
    pushCheck(checks, {
      id: 'lint',
      name: 'Linter',
      command: null,
      configured: false,
      notes: 'No ESLint/Biome config or npm run lint script detected',
    });
  }

  const biomeDedicated =
    hasBiomeConfig(root) || pkg?.devDependencies?.['@biomejs/biome'];
  if (biomeDedicated) {
    if (scripts['biome:check']) {
      pushCheck(checks, { id: 'biome', name: 'Biome check', command: run('biome:check') });
    } else if (scripts.biome) {
      pushCheck(checks, { id: 'biome', name: 'Biome check', command: run('biome') });
    } else if (!lintScript || !/biome/i.test(lintScript)) {
      pushCheck(checks, { id: 'biome', name: 'Biome check', command: `${pm} exec biome check .` });
    }
  } else {
    pushCheck(checks, {
      id: 'biome',
      name: 'Biome check',
      command: null,
      configured: false,
      notes: 'Biome not configured',
    });
  }

  if (scripts.typecheck) {
    pushCheck(checks, { id: 'typecheck', name: 'TypeScript', command: run('typecheck') });
  } else if (scripts['type-check']) {
    pushCheck(checks, { id: 'typecheck', name: 'TypeScript', command: run('type-check') });
  } else if (caps.typecheck?.present) {
    pushCheck(checks, {
      id: 'typecheck',
      name: 'TypeScript',
      command: `${pm} exec tsc --noEmit`,
    });
  } else {
    pushCheck(checks, {
      id: 'typecheck',
      name: 'TypeScript',
      command: null,
      configured: false,
      notes: 'No tsconfig / TypeScript or typecheck script detected',
    });
  }

  const formatCandidates = [
    ['format:check', 'Format check'],
    ['format-check', 'Format check'],
    ['prettier:check', 'Prettier'],
  ];
  let formatAdded = false;
  for (const [script, label] of formatCandidates) {
    if (scripts[script]) {
      pushCheck(checks, { id: 'format', name: label, command: run(script) });
      formatAdded = true;
      break;
    }
  }
  if (!formatAdded && scripts.format && /--check|check/i.test(scripts.format)) {
    pushCheck(checks, { id: 'format', name: 'Format check', command: run('format') });
    formatAdded = true;
  }
  if (!formatAdded && caps.format?.present) {
    pushCheck(checks, {
      id: 'format',
      name: 'Prettier / format',
      command: `${pm} exec prettier --check .`,
    });
    formatAdded = true;
  }
  if (!formatAdded && biomeDedicated) {
    pushCheck(checks, {
      id: 'format',
      name: 'Format check',
      command: `${pm} exec biome format --write=false .`,
    });
    formatAdded = true;
  }
  if (!formatAdded) {
    pushCheck(checks, {
      id: 'format',
      name: 'Formatting',
      command: null,
      configured: false,
      notes: 'No format:check / prettier / biome format script detected',
    });
  }

  for (const [script, cmd] of Object.entries(scripts)) {
    if (!/^check:/.test(script)) continue;
    if (checks.some((c) => c.id === `script:${script}`)) continue;
    pushCheck(checks, {
      id: `script:${script}`,
      name: `Custom (${script})`,
      command: run(script),
    });
  }
  for (const depScript of ['deps:check', 'depcheck', 'lint:deps']) {
    if (scripts[depScript]) {
      pushCheck(checks, {
        id: `script:${depScript}`,
        name: `Dependencies (${depScript})`,
        command: run(depScript),
      });
    }
  }
  if (scripts.validate && !/^eos\s+validate/i.test(scripts.validate)) {
    pushCheck(checks, {
      id: 'script:validate',
      name: 'validate script',
      command: run('validate'),
    });
  }

  return { packageManager: pm, checks };
}

function findingId(checkId, file, line, rule) {
  return `${checkId}|${file || '?'}|${line || 0}|${rule || 'unknown'}`;
}

function addFinding(findings, checkId, { file, line, rule, severity, message }) {
  const id = findingId(checkId, file, line, rule);
  if (findings.some((f) => f.id === id)) return;
  findings.push({
    id,
    checkId,
    file: file || '—',
    line: line || 0,
    rule: rule || '—',
    severity,
    message: (message || '').trim() || '—',
    fixApplied: severity === 'error' ? 'pending' : 'pending decision',
  });
}

export function parseCheckOutput(checkId, output = '', exitCode = 0) {
  const text = String(output || '');
  const findings = [];

  const tscRe = /^(.+?)\((\d+),(\d+)\):\s*(error|warning)\s+(TS\d+):\s*(.+)$/gm;
  let m;
  while ((m = tscRe.exec(text))) {
    addFinding(findings, checkId, {
      file: m[1],
      line: Number(m[2]),
      rule: m[5],
      severity: m[4] === 'warning' ? 'warning' : 'error',
      message: m[6],
    });
  }

  const eslintRe =
    /^\s*(\d+):(\d+)\s+(error|warning)\s+(.+?)\s+([\w@/.-]+)$/gm;
  const eslintFileRe = /^(.+)$/gm;
  const lines = text.split('\n');
  let currentFile = '';
  for (const line of lines) {
    const fileMatch = line.match(/^([^\s].*?)$/);
    const inline = line.match(/^(\d+):(\d+)\s+(error|warning)\s+(.+?)\s+([\w@/.-]+)\s*$/);
    if (inline) {
      addFinding(findings, checkId, {
        file: currentFile || '—',
        line: Number(inline[1]),
        rule: inline[5],
        severity: inline[3],
        message: inline[4],
      });
      continue;
    }
    if (line.match(/\.(tsx?|jsx?|mjs|cjs|vue)$/i) && !line.includes(' error ') && !line.includes(' warning ')) {
      currentFile = line.trim();
    }
  }

  const colonRe =
    /^(.+?):(\d+):(\d+)(?::\d+)?\s+[-–]?\s*(error|warning|info)\s+(.+?)(?:\s+\(([^)]+)\))?\s*$/gim;
  while ((m = colonRe.exec(text))) {
    if (findings.some((f) => f.file === m[1] && Number(f.line) === Number(m[2]))) continue;
    addFinding(findings, checkId, {
      file: m[1],
      line: Number(m[2]),
      rule: m[6] || checkId,
      severity: m[4] === 'warning' || m[4] === 'info' ? 'warning' : 'error',
      message: m[5],
    });
  }

  if (!findings.length && exitCode !== 0) {
    addFinding(findings, checkId, {
      file: '—',
      line: 0,
      rule: checkId,
      severity: 'error',
      message: text.split('\n').slice(-5).join(' ').trim() || 'Check failed',
    });
  }

  return findings;
}

function summarizeFindings(findings = []) {
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;
  return { errors, warnings };
}

function checkStatusFromRun({ configured, command, exitCode, findings }) {
  if (!configured || !command) return 'SKIPPED';
  const { errors, warnings } = summarizeFindings(findings);
  if (errors > 0 || exitCode !== 0) return 'FAIL';
  if (warnings > 0) return 'WARN';
  return 'PASS';
}

export function runStaticAnalysisChecks(root, capabilities = null) {
  const plan = detectStaticAnalysisChecks(root, capabilities);
  const results = [];
  let totalErrors = 0;
  let totalWarnings = 0;
  let autoFixed = 0;

  for (const check of plan.checks) {
    if (!check.command) {
      results.push({
        ...check,
        status: 'SKIPPED',
        exitCode: null,
        errors: 0,
        warnings: 0,
        findings: [],
        output: '',
      });
      continue;
    }
    try {
      const out = execSync(check.command, {
        cwd: root,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 180000,
        maxBuffer: 4 * 1024 * 1024,
      });
      const findings = parseCheckOutput(check.id, out, 0);
      const { errors, warnings } = summarizeFindings(findings);
      totalErrors += errors;
      totalWarnings += warnings;
      results.push({
        ...check,
        status: checkStatusFromRun({ ...check, exitCode: 0, findings }),
        exitCode: 0,
        errors,
        warnings,
        findings,
        output: out.slice(-4000),
      });
    } catch (err) {
      const combined = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n');
      const findings = parseCheckOutput(check.id, combined, err.status ?? 1);
      const { errors, warnings } = summarizeFindings(findings);
      totalErrors += errors;
      totalWarnings += warnings;
      results.push({
        ...check,
        status: checkStatusFromRun({
          ...check,
          exitCode: err.status ?? 1,
          findings,
        }),
        exitCode: err.status ?? 1,
        errors,
        warnings,
        findings,
        output: combined.slice(-4000),
      });
    }
  }

  return {
    runAt: new Date().toISOString(),
    packageManager: plan.packageManager,
    summary: { totalErrors, totalWarnings, autoFixed },
    checks: results,
  };
}

export function renderStaticAnalysisReportMarkdown(report = {}, { runId = '' } = {}) {
  const checks = report.checks || [];
  const summary = report.summary || {};
  const table = [
    '| Check | Command | Status | Errors | Warnings | Notes |',
    '|-------|---------|--------|--------|----------|-------|',
    ...checks.map((c) => {
      const cmd = c.command ? `\`${c.command}\`` : '—';
      const notes = c.notes || (c.status === 'SKIPPED' ? 'Not runnable' : '');
      return `| ${c.name} | ${cmd} | ${c.status} | ${c.errors ?? 0} | ${c.warnings ?? 0} | ${notes} |`;
    }),
  ].join('\n');

  const failRows = [];
  for (const c of checks) {
    for (const f of c.findings || []) {
      if (f.severity !== 'error' && c.status !== 'FAIL') continue;
      if (f.severity === 'error' || c.status === 'FAIL') {
        failRows.push(
          `| ${f.file}:${f.line} | ${f.rule} | ${f.severity} | ${f.message} | ${f.fixApplied} |`
        );
      }
    }
  }
  const warnRows = [];
  for (const c of checks) {
    for (const f of c.findings || []) {
      if (f.severity !== 'warning') continue;
      warnRows.push(
        `| ${f.id} | ${f.file}:${f.line} | ${f.rule} | ${f.message} | pending decision |`
      );
    }
  }

  return `# Static analysis report

<!-- EOS_ARTIFACT_STATUS: draft -->

- **Run ID:** ${runId || report.run_id || '—'}
- **Generated at:** ${report.runAt || report.generated_at || '—'}
- **Package manager:** ${report.packageManager || '—'}

## Summary

**Errors:** ${summary.totalErrors ?? 0} | **Warnings:** ${summary.totalWarnings ?? 0} | **Auto-fixed:** ${summary.autoFixed ?? 0}

## Checks

${table}

## Failures (errors)

| File:Line | Rule | Severity | Message | Fix applied |
|-----------|------|----------|---------|-------------|
${failRows.length ? failRows.join('\n') : '| — | — | — | — | — |'}

## Warnings (decision required)

| Finding ID | File:Line | Rule | Message | Decision |
|------------|-----------|------|---------|----------|
${warnRows.length ? warnRows.join('\n') : '| — | — | — | — | — |'}

**Gate:** FAIL if any check is FAIL or any warning lacks fix/accept decision before \`eos feature continue --confirm static-analysis\`.
`;
}

export function writeStaticAnalysisArtifact(run, report) {
  if (!run?.artifacts_dir) return null;
  const body = renderStaticAnalysisReportMarkdown(report, { runId: run.id });
  const dest = artifactPath(run.artifacts_dir, 'static-analysis-report');
  fs.writeFileSync(dest, body);
  return dest;
}

export function loadStaticAnalysisReport(root, run) {
  const jsonPath = path.join(eosDir(root), 'integrations', 'static-analysis-last.json');
  if (fileExists(jsonPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      if (!run?.id || !data.run_id || data.run_id === run.id) return data;
    } catch {
      /* fall through */
    }
  }
  if (!run?.artifacts_dir) return null;
  const dest = artifactPath(run.artifacts_dir, 'static-analysis-report');
  if (!fileExists(dest)) return null;
  return { raw: fs.readFileSync(dest, 'utf8') };
}

export function persistStaticAnalysisRun(root, run, report) {
  writeStaticAnalysisArtifact(run, report);
  const jsonOut = path.join(eosDir(root), 'integrations', 'static-analysis-last.json');
  fs.mkdirSync(path.dirname(jsonOut), { recursive: true });
  fs.writeFileSync(jsonOut, JSON.stringify({ ...report, run_id: run?.id }, null, 2));
  return jsonOut;
}

export function warningsNeedingDecision(report, decisions = {}) {
  const pending = [];
  for (const c of report?.checks || []) {
    for (const f of c.findings || []) {
      if (f.severity !== 'warning') continue;
      const d = decisions[f.id];
      if (!d) pending.push(f);
      else if (d.action === 'accept' && !String(d.reason || '').trim()) pending.push(f);
    }
  }
  return pending;
}

export function staticAnalysisHasBlockingFailures(report) {
  if (!report?.checks?.length) return true;
  return report.checks.some((c) => c.status === 'FAIL') || (report.summary?.totalErrors ?? 0) > 0;
}

export function staticAnalysisGateReady(report, session) {
  const sa = session?.static_analysis || {};
  if (!report) return { ok: false, reason: 'No static analysis report — run `eos intel static-analysis --run`.' };
  if (staticAnalysisHasBlockingFailures(report)) {
    return { ok: false, reason: 'Static analysis has failing checks or errors.' };
  }
  const pending = warningsNeedingDecision(report, sa.warning_decisions || {});
  if (pending.length) {
    return {
      ok: false,
      reason: `Warnings require a decision: ${pending.map((p) => p.id).join(', ')}`,
    };
  }
  return { ok: true };
}

export function staticAnalysisRequired(root) {
  return Boolean(readPackageJson(root));
}