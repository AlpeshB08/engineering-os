# Engineering OS

**AI-agnostic, workflow-driven `/feature` delivery for any AI coding assistant.**

Engineering OS turns a Jira ticket, Figma design, or plain task description into a
tested, verified feature through one coherent, conversational workflow — the same
active run from intake to delivery, with human decisions and approvals happening
**in the chat**, never in a separate CLI ceremony.

It is **repository-aware**, **workflow-driven** (not prompt-driven), and
**tool-independent**. Thin adapters map the same core to each AI tool (Cursor,
Claude Code, GitHub Copilot, Cline, Roo Code, Windsurf, and others).

## Why Engineering OS?

Most AI coding setups are a pile of prompts. Engineering OS replaces that with:

- One declared `/feature` workflow that orchestrates every phase automatically
- Required artifacts (contract, plan, verification evidence) before code
- Human approval gates and clarifications resolved in the same conversation
- Capability detection so agents never assume missing systems (backend, E2E, …)
- A fail-closed mutation guard so application code cannot change before it is authorized

## Core principles

1. Discover before implementing
2. Reuse before creating
3. Repository-first, AI-second
4. Never assume missing systems (especially backend and E2E)
5. Never modify architecture without approval
6. Generate evidence, not assumptions
7. Verification is mandatory before delivery

See [docs/principles.md](docs/principles.md).

## The `/feature` workflow

Engineering OS ships a single, authoritative workflow: **`feature-development`**,
driven end-to-end through `eos feature`. Its phases run in one active run:

```
Intake            Jira / Figma / task description (no application code is touched)
  → Discovery     Ingest and normalize the requirement source
  → Clarification Ask every unresolved question in chat; re-analyze after each
                  answer and ask any newly discovered question before proceeding
  → Testing       Decide unit / integration / E2E / manual QA. E2E is never
    strategy      auto-installed; if it is appropriate but unavailable the user
                  must explicitly decide to proceed without it
  → Test cases    Generate copy-pasteable test cases before any code is written
  → Confirmation  Explicit user confirmation of the testing approach and cases
  → Approval      Contract / plan (and, if flagged, architecture) gates
  → Implement     Only now can application code be mutated
  → Test          Validate that the claimed test files actually exist and run
    execution     them; report real results
  → Regression    Analyze blast radius, generate REG scenarios, require
                  current-run evidence (automated and/or user-confirmed manual)
  → Verify        AC → implementation + test + execution evidence chain
  → Review        →  Deliver  →  Completion report
```

The whole flow stays in the same conversation. The agent runs the `eos` commands
on your behalf; **you never have to run a CLI command to resume the workflow.**
Temporary run artifacts are cleaned automatically on successful completion, while
the durable delivery record and permanent project metadata are preserved.

## Install

**npm (recommended)**

```bash
npm install -g feature-delivery-cli    # or: npm install -D feature-delivery-cli in your repo
```

**GitHub**

```bash
git clone https://github.com/AlpeshB08/engineering-os
cd engineering-os && npm install && npm link
```

## Quick start (wire into a repo)

```bash
cd /path/to/your-app
eos init
eos detect

# Cursor — copy adapter from install (global or node_modules)
EOS_ROOT="$(npm root -g 2>/dev/null)/feature-delivery-cli"
[ -d "$EOS_ROOT" ] || EOS_ROOT="$(npm root)/feature-delivery-cli"
cp -R "$EOS_ROOT/adapters/cursor/.cursor" .
chmod +x .cursor/hooks/guard-implementation.sh
cp "$EOS_ROOT/adapters/generic/ENGINEERING_OS.md" "$EOS_ROOT/adapters/generic/AGENTS.md" .

eos validate
```

See [examples/quick-install/README.md](examples/quick-install/README.md) for the full sample.

## Using `/feature`

Start in chat or CLI:

```bash
eos feature --jira PROJ-123 --figma 'https://www.figma.com/design/...?node-id=1-2' --context "what to build"
```

The assistant drives `eos feature continue` for clarifications, `--confirm test-cases` before code, `--implemented` for test execution, then Figma parity, static analysis, regression, and delivery. See [docs/workflows/feature-development.md](docs/workflows/feature-development.md).

> You never run these yourself — the assistant does — but under the hood each of your
> answers/approvals is one `eos feature continue` call in the same run:
> ```bash
> eos feature continue --answer "..."               # answer a clarification
> eos feature continue --confirm testing-strategy   # confirm the strategy
> eos feature continue --confirm test-cases         # confirm cases → implement
> eos feature continue --implemented --summary "..." --tests-created "path/to/test"
> eos feature continue --confirm regression
> eos feature continue --confirm review
> eos feature continue --confirm delivery
> ```

**Tip:** `eos status` shows phase, pending questions, and blockers.

### Guard hook (Cursor)

- **Optional.** Copy hooks only if you want hard mutation guards during `/feature`.
- **Missing `eos` on PATH:** wrapper is **fail-open** (edits allowed; stderr warns). No writes outside your repo.
- **`eos` available:** `eos guard hook` is **fail-closed** for governed application paths during an active run.
- **Disable locally:** `mv .cursor/hooks.json .cursor/hooks.json.off` and reload Cursor.

### Opt out (not blocked by this workflow)

Engineering OS is optional — Cursor, Claude, Copilot, and other IDEs work without it. To unblock edits, stop a run, or remove EOS from a repo: **[docs/opt-out.md](docs/opt-out.md)**.

### Configuration

| Concern | Where |
|--------|--------|
| Figma link | `eos feature --figma '…?node-id=…'` or Jira intake |
| Figma MCP | `.cursor/mcp.json` Figma server (optional) |
| Lint / type gate | Your `package.json` scripts (`lint`, `typecheck`, …); `eos intel static-analysis --run` |
| Coding conventions | `adapters/skill/` + `.engineering-os/knowledge-base/patterns/` + `eos knowledge index` |

### Upgrade and rollback

```bash
npm update -g feature-delivery-cli          # or refresh git clone + npm link
cp -R "$(npm root -g)/feature-delivery-cli/adapters/cursor/.cursor" .   # refresh Cursor files
eos detect && eos validate
```

Rollback: reinstall a prior version (`npm i -g feature-delivery-cli@<version>`) or restore backup of `.engineering-os/` and `.cursor/`.

### Troubleshooting

**`eos: command not found`**

```bash
npm install -g feature-delivery-cli
# or ensure $(npm bin -g) is on PATH
export ENGINEERING_OS_HOME="$(npm root -g)/feature-delivery-cli"
```

Cursor hooks need `eos` on a **non-interactive** PATH (nvm/fnm often hide it). Symlink: `sudo ln -s "$(which eos)" /usr/local/bin/eos`.

See [docs/installing-into-a-repo.md](docs/installing-into-a-repo.md) and [docs/publishing.md](docs/publishing.md).

## CLI (`eos`)

| Command | Purpose |
|---------|---------|
| `eos init` | Scaffold `.engineering-os/` in the current repo |
| `eos detect` | Detect capabilities and refresh the Repository Profile |
| `eos feature [--jira …] [--figma …] [--context …]` | Start the `/feature` workflow with structured intake |
| `eos feature continue …` | Advance the active run in the same conversation (answers, confirmations, implementation evidence) |
| `eos status` | Show phase, gates, pending decisions, blockers |
| `eos next` | Print AI-readable instructions for the current phase |
| `eos decision list \| answer <id> --option <id>` | Inspect / answer a workflow decision |
| `eos gate <id> --approve \| --reject` | Low-level approval primitive (the conversation drives these for you) |
| `eos guard implementation [--path <file>]` | Check whether application mutation is authorized |
| `eos verify run \| report` | Execute capability-gated checks / final readiness report |
| `eos cleanup [--dry-run] [--run <id>]` | Safely remove finalized run-owned temporary artifacts |
| `eos validate [--framework]` | Validate workflow, state, and schemas |

Intelligence helpers (`eos intel scan|graphs|impact|reuse|change-impact|jira|figma|verify-matrix|backend|test-strategy`), `eos context`, and `eos knowledge …` support the workflow. Run `eos help` for the full list.

## Repository layout

```
engineering-os/
├── docs/               # Framework documentation
├── engine/             # CLI, schemas, and tests
├── workflows/          # The feature-development workflow definition
├── phases/             # Shared phase instructions
├── templates/          # Artifact templates
├── standards/          # Enforceable engineering standards
├── checklists/         # QA and regression checklists
├── knowledge-base/     # Patterns, anti-patterns, ADRs, playbooks
└── adapters/           # Cursor, Claude Code, Copilot, Generic
```

## Adapters

| Tool | Path |
|------|------|
| Cursor | [adapters/cursor](adapters/cursor) |
| Claude Code | [adapters/claude-code](adapters/claude-code) |
| GitHub Copilot | [adapters/copilot](adapters/copilot) |
| Generic (Cline, Roo, Windsurf, …) | [adapters/generic](adapters/generic) |
| **AGENTS.md** (Codex CLI, Gemini CLI, Amp, Jules, …) | [adapters/agents-md](adapters/agents-md) |
| **Agent Skill** (`SKILL.md` for Cursor / Claude / Copilot) | [adapters/skill](adapters/skill) |

Adapters never embed workflow logic. They instruct agents to run `eos status` /
`eos next`, present questions and approvals in chat, fill templates, and stop at gates.

## MCP server (recommended for reliability)

Instead of relying on the agent to *choose* to type `eos` commands, expose the workflow as
typed MCP tools. The agent then drives `/feature` through a tool contract, so steps cannot be
silently skipped:

```bash
npm install @modelcontextprotocol/sdk   # optional dependency
eos-mcp                                  # stdio MCP server
```

Register it with your client (example):

```json
{ "mcpServers": { "engineering-os": { "command": "eos-mcp" } } }
```

Tools: `feature_start`, `feature_continue`, `feature_status`, `guard_check`.
The core `eos` CLI does not depend on the SDK — if it is not installed, only `eos-mcp` is unavailable.

## Documentation

- [Getting started](docs/getting-started.md)
- [Architecture](docs/architecture.md)
- [Concepts](docs/concepts.md)
- [Installing into a repo](docs/installing-into-a-repo.md)
- [Opt out / unblock](docs/opt-out.md)
- [Engineering Intelligence](docs/intelligence.md)
- [Mutation enforcement](docs/mutation-enforcement.md)
- [Feature Development workflow](docs/workflows/feature-development.md)
- [Feature Development walkthrough](docs/workflows/feature-development-walkthrough.md)

## Consumer state

After `eos init`, the target repo contains:

```
.engineering-os/
├── state.json
├── repository-profile.md
├── artifacts/<run-id>/     # cleaned automatically after successful delivery
└── knowledge-base/          # optional overlay
```

## License

MIT — see [LICENSE](LICENSE).
