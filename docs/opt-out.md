# Opt out — work without Engineering OS

Engineering OS is **optional**. Your IDE and agents work normally if you do not install adapters or you turn enforcement off.

## Never get blocked (recommended defaults)

- **Do not copy** `.cursor/hooks.json` unless you want hard mutation guards.
- If hooks are installed but `eos` is missing, the wrapper is **fail-open** (edits still work; stderr warns).
- **Do not run** `eos init` in a repo where you do not want workflow state.

## Cursor feels blocked (edits denied)

**Fastest — disable hooks only:**

```bash
cd /path/to/your-repo
mv .cursor/hooks.json .cursor/hooks.json.off
# restart Cursor or reload window
```

**Or** remove hook wiring and keep rules:

```bash
rm -f .cursor/hooks.json
rm -rf .cursor/hooks
```

**If `eos` is installed** and hooks call it, you can also uninstall the CLI; the hook wrapper then stays fail-open.

## Stop an active `/feature` run (keep EOS for later)

```bash
eos abort-run
# optional: clear pending validation noise
eos validate
```

## Leave workflow entirely (repo back to “normal”)

```bash
cd /path/to/your-repo

# 1. Stop enforcement
rm -f .cursor/hooks.json
rm -rf .cursor/hooks

# 2. Remove agent instructions (optional)
rm -f ENGINEERING_OS.md AGENTS.md
rm -f .cursor/rules/engineering-os.mdc
rm -f .cursor/commands/feature.md

# 3. Remove local workflow state (optional; loses run history)
rm -rf .engineering-os

# 4. Uninstall npm package (optional)
npm uninstall feature-delivery-cli
```

Your application source is unchanged. `.gitignore` entries for `.engineering-os/` can stay; they do not affect builds.

## Claude Code / Copilot / other IDEs

No hooks are installed by default. Delete or ignore copied `CLAUDE.md`, `ENGINEERING_OS.md`, or Copilot instructions if you do not want agents to call `eos`. The repo is not modified by the framework unless an agent runs `eos init` or you add hooks.

## Still use the repo; skip workflow for one task

Tell the agent: *“Do not use Engineering OS or `eos` for this task.”* Remove or disable hooks if the agent ignores that and Cursor still intercepts tools.