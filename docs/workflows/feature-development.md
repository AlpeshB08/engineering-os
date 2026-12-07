# Workflow: Feature Development

**ID:** `feature-development`

## Purpose

Deliver a feature from discovery through delivery preparation with contracts, intelligence-backed plans, gates, and verification.

## Phase sequence

bootstrap → discover → contract → plan → approve → implement → verify → review → deliver

## Primary entry: same-chat `/feature`

```bash
eos feature --jira PROJ-123 [--figma URL] [--context "..."]
eos feature --figma URL [--context "..."]
eos feature --context "plain task description"
```

This starts intake and analysis, then returns an `EOS_FEATURE_TURN` for the **same conversation**. The user answers in chat. The agent continues the same run:

```bash
eos feature continue --answer "<user reply>"
eos feature continue --confirm testing-strategy
eos feature continue --confirm test-cases
eos feature continue --implemented --summary "..." --tests-created "..."
eos intel figma-parity --from-json <parity.json>   # UI features only — after implement
eos feature continue --confirm figma-parity
eos intel static-analysis --run                       # after figma parity (all features with package.json)
eos feature continue --static-warning <id> --static-action fix|accept [--static-reason "..."]
eos feature continue --confirm static-analysis
eos feature continue --confirm manual-qa
eos feature continue --confirm regression
eos feature continue --confirm review
eos feature continue --confirm delivery
```

Do not ask the user to run `eos gate` or `eos decision answer` to continue `/feature`. Required approvals are recorded from explicit conversational confirmation. Application mutation stays blocked until those gates are satisfied. `--implemented` records implementation evidence only; it cannot skip verify → review → deliver.

Jira is not required. Figma-only and task-description intake are valid; the engine builds a contract from available information and asks in the same chat when acceptance criteria or scope are insufficient. It never invents requirements.

After successful delivery and cleanup, `/feature` renders a durable completion report (implementation, tests, regression, verification, review, delivery, cleanup). It does not finish with “No active feature run.”

Lifecycle: intake → clarification → testing strategy → test cases → implement → **Figma parity (UI)** → **static analysis** → manual QA → regression → verify → review → deliver.

### Figma parity (UI features — mandatory)

**Placement:** After `eos feature continue --implemented` succeeds and **before** manual QA, regression, or verify.

1. **Detect source** — Figma MCP (`.cursor/mcp.json` + figma server) and/or Figma URL with `node-id` from intake/Jira/discovery.
2. **Resolve nodes** — Every in-scope component must map to a Figma node id (from discovery `components[]` + feature impact). Unresolved → STOP; list names (no guessing).
3. **Compare** — Layout/spacing, typography, colors/tokens, sizing, states, icons, copy (per component).
4. **Report** — Stable markdown table in `figma-parity-report.md` + JSON ingest via `eos intel figma-parity --from-json`.
5. **Gate** — Any `Matched = N` or missing node blocks `eos feature continue --confirm figma-parity`. Re-run after UI file changes (fingerprint invalidates prior pass).

**Source behavior**

| Inputs | Behavior |
|--------|----------|
| MCP only | Use MCP for specs/screenshots; node ids from discovery/impact must still be explicit |
| Link only | Use URL + `node-id`; agent/MCP optional for screenshots |
| Both | MCP primary; link is frame-of-record |
| Neither | Block with message — developer must supply link or enable MCP |

Reproducible agent instructions are emitted on the `figma_parity` turn (`FIGMA_PARITY_AGENT_PROMPT` in engine).

### Static analysis (mandatory when `package.json` exists)

**Placement:** After Figma parity (or immediately after implement for non-UI) and **before** manual QA, regression, or verify.

1. **Detect** — lint (ESLint/Biome script or config), `biome check`, TypeScript (`typecheck` / `tsc --noEmit`), format (`format:check` / Prettier / Biome), `check:*` / `deps:check` / repo `validate` scripts. Uses lockfile package manager (npm/pnpm/yarn/bun). Missing scripts → explicit **SKIPPED** row (not silent).
2. **Run** — `eos intel static-analysis --run` (prefers project scripts). Captures stdout/stderr; parses file, line, rule, severity where possible.
3. **Gate** — any check **FAIL** or error finding blocks confirm. **WARN** findings need per-id decision: `fix` or `accept` with `--static-reason`.
4. **Re-run** — UI/impl fingerprint change invalidates prior confirm (same as Figma parity).

Report artifact: `static-analysis-report.md` (summary table + failures + warning IDs).

## Key artifacts

- Repository Profile / Project DNA
- Discovery notes (Jira + optional Figma sections)
- Feature Contract
- Feature Impact / Reuse Analysis / Backend Dependency
- Implementation Plan / Verification Plan (strategy, scenarios, matrix)
- Verification evidence (execution vs scenarios separated)
- Review notes / Delivery Preparation

## Gates

- `contract-approval` after contract phase
- `architecture-approval` when architectural impact is flagged
- **`plan-approval`** on approve phase (mandatory before implement)
- `delivery-signoff` before closing the run

## Intelligence during plan

The pipeline runs plan intelligence automatically. Manual commands are thin wrappers:

```bash
eos feature orchestrate-plan   # same step functions as pipeline
eos intel jira --from-json …   # agent ingest + pipeline resume
eos intel figma --from-json …  # agent ingest + pipeline resume
```

Individual commands (only if orchestration blocked):

```bash
eos intel impact
eos intel reuse "<need>"
eos intel backend
eos intel test-strategy
eos intel verify-matrix
```

## Verification

```bash
eos verify run      # capability-gated engineering checks → evidence
eos verify report   # READY FOR REVIEW | NOT READY | BLOCKED
```

Final status is evidence-driven — not granted when an evidence section merely exists.
The verify phase cannot be completed until the current run reports `READY FOR REVIEW`.
After review, delivery preparation, and run-bound `delivery-signoff`, completing the
deliver phase automatically cleans temporary feature artifacts. Blocked, failed, and
verification-incomplete runs remain available for inspection and manual cleanup.

## Integrations

- [Jira (hybrid REST + agent)](../integrations/jira.md)
- [Figma (agent discovery)](../integrations/figma.md)

## Legacy start (without intake)

```bash
eos start feature-development
```

## Walkthrough

See [feature-development-walkthrough.md](feature-development-walkthrough.md).
