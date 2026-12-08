# Cursor Adapter

## Install — optional `/feature` only

Does not install a mutation guard. Normal prompts stay on the project's own rules.

```bash
mkdir -p .cursor/commands .cursor/skills/engineering-os-feature
cp /path/to/engineering-os/adapters/cursor/.cursor/commands/feature.md .cursor/commands/
cp /path/to/engineering-os/adapters/skill/engineering-os-feature/SKILL.md .cursor/skills/engineering-os-feature/
```

Do not copy `.cursor/rules/engineering-os.mdc` (`alwaysApply: true` runs on every prompt) or `AGENTS.md`.

## Mutation guard hooks (optional hard mode)

Shipped `.cursor/hooks.json` sets `failClosed: false` on `preToolUse`, `beforeShellExecution`, and `beforeMCPExecution`. Missing `eos` prints `{"permission":"allow"}` and exits 0.

Copy hooks only if you want the guard. Set `failClosed: true` only for hard blocking. With `eos` installed and `.engineering-os/` initialized, `eos guard hook` still denies application edits outside an approved implement phase. That deny needs `eos` on PATH. See `.cursor/hooks/README.md`.
