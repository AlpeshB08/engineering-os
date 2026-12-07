/**
 * Mandatory Figma design parity — source detection, node resolution, report ingest, gate.
 */

import fs from 'node:fs';
import path from 'node:path';
import { artifactPath } from '../artifacts.js';
import { fileExists, eosDir } from '../paths.js';
import { parseFigmaUrl, loadFigmaDiscovery } from './figma.js';
import { loadNormalizedJira } from './jira.js';
import { extractAcceptanceCriteria } from '../intelligence/verificationMatrix.js';

export const FIGMA_PARITY_AGENT_PROMPT = `You are running the Engineering OS **Figma parity check** for the current feature.

## Inputs (use in this order)
1. **MCP Figma** — if the workspace has a Figma MCP server, use it as the primary source for node metadata, tokens, and screenshots.
2. **Figma link** — if a design URL with \`node-id\` is in intake/Jira, use it for every in-scope component. Convert \`node-id=1-2\` → \`1:2\` when calling MCP or REST.
3. If **neither** is available, STOP and tell the developer to supply a Figma link or enable MCP — do not invent values.

## Resolve nodes (blocking)
- List every UI component in scope (from feature impact + contract).
- Each component MUST map to an exact Figma node id (\`123:456\`).
- If any component cannot be resolved, STOP and list **Unresolved nodes** by name — never guess.

## Compare spec-by-spec (per component)
For each resolved node, compare Figma vs built UI:
- Layout / spacing (padding, margin, gap, alignment)
- Typography (family, size, weight, line-height, letter-spacing)
- Colors (fills, borders, text) vs design tokens
- Sizing (width, height, min/max, breakpoints)
- States: default, hover, focus, active, disabled, error, empty, loading
- Iconography (size, stroke, position)
- Content (labels, placeholders, helper text, error copy)

## Evidence
- Capture **side-by-side screenshots**: Figma frame vs running build (same viewport).
- Record paths or URLs in the JSON below.

## Output
Write JSON matching \`figmaParityReportSchema\` and ingest with:
\`eos intel figma-parity --from-json <path>\`

Gate: **all_matched** must be true for every in-scope component before \`eos feature continue --confirm figma-parity\`.`;

export const SPEC_DIMENSIONS = [
  'layout',
  'typography',
  'colors',
  'sizing',
  'states',
  'iconography',
  'content',
];

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function figmaNodeIdFromUrl(url = '') {
  const m = String(url).match(/[?&]node-id=([^&]+)/i);
  if (!m) return null;
  return decodeURIComponent(m[1]).replace(/-/g, ':');
}

export function detectFigmaMcpConfigured(root) {
  const candidates = [
    path.join(root, '.cursor', 'mcp.json'),
    path.join(root, '.cursor', 'mcp.jsonc'),
    path.join(eosDir(root), 'integrations', 'figma-mcp.json'),
  ];
  for (const file of candidates) {
    if (!fileExists(file)) continue;
    const text = fs.readFileSync(file, 'utf8').toLowerCase();
    if (/figma/.test(text) && /mcpServers|mcp_servers|servers/.test(text)) {
      return { configured: true, evidence: path.relative(root, file) };
    }
  }
  return { configured: false, evidence: null };
}

export function extractFigmaUrlsFromText(text = '') {
  const urls = [];
  const re = /https?:\/\/(?:www\.)?figma\.com\/(?:design|file|board|slides)\/[^\s)]+/gi;
  let m;
  while ((m = re.exec(text))) urls.push(m[0]);
  return urls;
}

export function detectFigmaParitySource(root, state = {}) {
  const intake = state.feature_intake || {};
  const mcp = detectFigmaMcpConfigured(root);
  const links = new Set();
  if (intake.figma?.url) links.add(intake.figma.url);
  const discovery = loadFigmaDiscovery(root);
  if (discovery?.url) links.add(discovery.url);
  if (intake.jira?.key) {
    const jira = loadNormalizedJira(root, intake.jira.key);
    for (const url of extractFigmaUrlsFromText(JSON.stringify(jira || {}))) links.add(url);
    for (const url of extractFigmaUrlsFromText(jira?.description || '')) links.add(url);
  }
  for (const url of extractFigmaUrlsFromText(intake.context || '')) links.add(url);

  const withNode = [...links].filter((u) => figmaNodeIdFromUrl(u));
  const link = withNode[0] || [...links][0] || null;

  let mode = 'none';
  if (mcp.configured && link) mode = 'both';
  else if (mcp.configured) mode = 'mcp';
  else if (link) mode = 'link';

  const linkHasNodeId = Boolean(link && figmaNodeIdFromUrl(link));

  return {
    mode,
    mcp: mcp.configured,
    mcpEvidence: mcp.evidence,
    link,
    linkHasNodeId,
    urls: [...links],
    blockReason:
      mode === 'none'
        ? 'UI feature requires a Figma link (with node-id) or a configured Figma MCP server. Supply one before marking UI work complete.'
        : mode === 'link' && !linkHasNodeId
          ? 'Figma URL present but missing node-id — provide a deep link to the frame or component.'
          : null,
  };
}

function parseImpactComponentPaths(impactText = '') {
  const section = impactText.split('## Components')[1]?.split('\n## ')[0] || '';
  const paths = [];
  for (const line of section.split('\n')) {
    const m = line.match(/^- `([^`]+)`/);
    if (m) paths.push(m[1]);
  }
  return paths;
}

function componentNameFromPath(rel = '') {
  const base = path.basename(rel, path.extname(rel));
  return base || rel;
}

export function listComponentsInScope({ root, state, run } = {}) {
  const components = new Map();
  const discovery = loadFigmaDiscovery(root);
  for (const item of discovery?.components || []) {
    if (typeof item === 'string') {
      components.set(item, { name: item, figma_node_id: null, code_path: null });
    } else if (item && typeof item === 'object') {
      const name = item.name || item.component || 'unknown';
      components.set(name, {
        name,
        figma_node_id: item.figma_node_id || item.node_id || item.nodeId || null,
        code_path: item.code_path || item.path || null,
      });
    }
  }
  if (run?.artifacts_dir) {
    const impactPath = artifactPath(run.artifacts_dir, 'feature-impact');
    if (fileExists(impactPath)) {
      const impactText = fs.readFileSync(impactPath, 'utf8');
      for (const rel of parseImpactComponentPaths(impactText)) {
        const name = componentNameFromPath(rel);
        if (!components.has(name)) {
          components.set(name, { name, figma_node_id: null, code_path: rel });
        } else {
          const cur = components.get(name);
          cur.code_path = cur.code_path || rel;
        }
      }
    }
  }
  return [...components.values()];
}

export function validateParityReportSchema(report = {}, scope = []) {
  const errors = [];
  const rows = report.components || [];
  if (!Array.isArray(rows)) errors.push('components must be an array');

  const byName = new Map(rows.map((r) => [r.component, r]));
  const unresolved = [];
  for (const comp of scope) {
    const row = byName.get(comp.name);
    if (!row) {
      unresolved.push(comp.name);
      continue;
    }
    if (!row.figma_node_id) unresolved.push(comp.name);
    if (row.matched !== true && row.matched !== false && row.matched !== 'Y' && row.matched !== 'N') {
      errors.push(`component ${comp.name}: matched must be true/false or Y/N`);
    }
    if (!row.figma_screenshot && !row.build_screenshot) {
      errors.push(`component ${comp.name}: requires figma_screenshot and build_screenshot references`);
    }
  }
  if (unresolved.length) {
    errors.push(`unresolved nodes: ${unresolved.join(', ')}`);
  }
  const anyN = rows.some((r) => r.matched === false || r.matched === 'N');
  if (anyN && report.all_matched) {
    errors.push('all_matched cannot be true when a component is unmatched');
  }
  return { ok: errors.length === 0, errors, unresolved, anyN };
}

export function normalizeParityRow(row = {}) {
  const matched =
    row.matched === true || row.matched === 'Y'
      ? 'Y'
      : row.matched === false || row.matched === 'N'
        ? 'N'
        : 'N';
  const diff =
    row.diff ||
    row.diffs?.join('; ') ||
    (row.specs
      ? SPEC_DIMENSIONS.filter((k) => row.specs[k] && row.specs[k] !== 'ok' && row.specs[k] !== 'match')
          .map((k) => `${k}: ${row.specs[k]}`)
          .join('; ')
      : '') ||
    '—';
  return {
    component: row.component,
    figma_node_id: row.figma_node_id || '—',
    matched,
    diff: diff || '—',
    fix_applied: row.fix_applied || row.fix || '—',
    figma_screenshot: row.figma_screenshot || row.figmaScreenshot || '—',
    build_screenshot: row.build_screenshot || row.buildScreenshot || '—',
    specs: row.specs || {},
  };
}

export function renderParityReportMarkdown(report = {}, { runId = '', source = {} } = {}) {
  const rows = (report.components || []).map(normalizeParityRow);
  const allMatched = rows.every((r) => r.matched === 'Y') && !report.unresolved?.length;
  const status = allMatched ? 'complete' : 'draft';
  const table = [
    '| Component | Figma node id | Matched | Diff (spec vs build) | Fix applied | Figma screenshot | Build screenshot |',
    '|-----------|---------------|---------|----------------------|-------------|------------------|------------------|',
    ...(rows.length
      ? rows.map(
          (r) =>
            `| ${r.component} | ${r.figma_node_id} | ${r.matched} | ${r.diff} | ${r.fix_applied} | ${r.figma_screenshot} | ${r.build_screenshot} |`
        )
      : ['| _(none)_ | — | — | — | — | — | — |']),
  ].join('\n');
  const unresolved = (report.unresolved || []).map((n) => `- ${n}`).join('\n') || '- _(none)_';
  return `# Figma parity report

<!-- EOS_ARTIFACT_STATUS: ${status} -->

- **Run ID:** ${runId || report.run_id || '—'}
- **Generated at:** ${report.generated_at || new Date().toISOString()}
- **Source mode:** ${report.source?.mode || source.mode || '—'}
- **Figma URL:** ${report.source?.figma_url || source.link || '—'}
- **MCP Figma:** ${report.source?.mcp ? 'yes' : source.mcp ? 'yes' : 'no'}
- **All matched:** ${allMatched ? 'yes' : 'no'}

## Parity gate

${allMatched ? 'All in-scope components matched. Safe to confirm figma-parity.' : '**BLOCKED** — at least one component is unmatched or unresolved.'}

## Component parity

${table}

## Unresolved nodes

${unresolved}
`;
}

export function loadParityReport(run) {
  if (!run?.artifacts_dir) return null;
  const p = artifactPath(run.artifacts_dir, 'figma-parity-report');
  if (!fileExists(p)) return null;
  const text = fs.readFileSync(p, 'utf8');
  const allYes = /\*\*All matched:\*\* yes/i.test(text);
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('|') || line.includes('Component |')) continue;
    if (/^\|-/.test(line.replace(/\s/g, ''))) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length >= 7 && cells[0] && !cells[0].startsWith('_(')) {
      rows.push({
        component: cells[0],
        figma_node_id: cells[1],
        matched: cells[2],
        diff: cells[3],
        fix_applied: cells[4],
        figma_screenshot: cells[5],
        build_screenshot: cells[6],
      });
    }
  }
  return { path: p, all_matched: allYes, components: rows, raw: text };
}

export function writeParityReportArtifact(run, report, source = {}) {
  const body = renderParityReportMarkdown(report, { runId: run.id, source });
  const dest = artifactPath(run.artifacts_dir, 'figma-parity-report');
  fs.writeFileSync(dest, body);
  return dest;
}

export function ingestFigmaParityFromJson(root, run, jsonPath, state = {}) {
  const raw = readJson(jsonPath);
  if (!raw) throw new Error(`Invalid parity JSON: ${jsonPath}`);
  const source = detectFigmaParitySource(root, state);
  raw.source = raw.source || {
    mode: source.mode,
    figma_url: source.link,
    mcp: source.mcp,
  };
  raw.generated_at = raw.generated_at || new Date().toISOString();
  raw.run_id = raw.run_id || run?.id;

  const scope = listComponentsInScope({ root, state, run });
  const validation = validateParityReportSchema(raw, scope);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors, unresolved: validation.unresolved, report: raw };
  }
  raw.all_matched = (raw.components || []).every(
    (r) => r.matched === true || r.matched === 'Y'
  );
  if (run?.artifacts_dir) {
    writeParityReportArtifact(run, raw, source);
  }
  const jsonOut = path.join(eosDir(root), 'integrations', 'figma-parity-last.json');
  fs.mkdirSync(path.dirname(jsonOut), { recursive: true });
  fs.writeFileSync(jsonOut, JSON.stringify(raw, null, 2));
  return { ok: true, report: raw, all_matched: raw.all_matched, path: jsonOut };
}

export function isUiFeature(state = {}, run = {}, contractText = '', root = '') {
  const intake = state.feature_intake || {};
  if (intake.figma?.url) return true;
  const discovery = root ? loadFigmaDiscovery(root) : null;
  if (discovery?.discovery?.complete) return true;
  const combined = contractText.toLowerCase();
  if (/\b(ui|screen|page|component|layout|figma|design)\b/.test(combined)) return true;
  if (run?.artifacts_dir) {
    const impactPath = artifactPath(run.artifacts_dir, 'feature-impact');
    if (fileExists(impactPath)) {
      const impact = fs.readFileSync(impactPath, 'utf8');
      if (parseImpactComponentPaths(impact).length > 0) return true;
      if (/## Routes \/ screens[\s\S]*?^-\s+`/m.test(impact)) return true;
    }
  }
  const ac = extractAcceptanceCriteria(contractText);
  return ac.some((line) => /\b(ui|screen|page|toggle|button|form|modal)\b/i.test(line));
}

export function figmaParityGateSatisfied(root, state, run, session, { forConfirm = false } = {}) {
  if (!session?.figma_parity?.required) return { ok: true, skipped: true };
  if (session.figma_parity.status === 'blocked_no_source') {
    return { ok: false, reason: session.figma_parity.block_reason || 'Figma source missing' };
  }
  if (!forConfirm && !session.figma_parity.confirmed) {
    return { ok: false, reason: 'Figma parity check not confirmed for this implementation.' };
  }
  const report = loadParityReport(run);
  if (!report?.all_matched) {
    return { ok: false, reason: 'Figma parity report missing or not all matched.' };
  }
  if (session.figma_parity.stale) {
    return { ok: false, reason: 'UI changed since last parity check — re-run Figma parity.' };
  }
  return { ok: true };
}

export function computeUiImplementationFingerprint(root, run, session) {
  const files = new Set([
    ...(session.implementation?.tests_created || []),
  ]);
  if (run?.artifacts_dir) {
    const impactPath = artifactPath(run.artifacts_dir, 'feature-impact');
    if (fileExists(impactPath)) {
      for (const rel of parseImpactComponentPaths(fs.readFileSync(impactPath, 'utf8'))) {
        files.add(rel);
      }
    }
  }
  const parts = [];
  for (const rel of [...files].sort()) {
    const abs = path.join(root, rel);
    if (!fileExists(abs)) continue;
    const stat = fs.statSync(abs);
    parts.push(`${rel}:${stat.mtimeMs}`);
  }
  return parts.join('|') || 'no-ui-files';
}