# Engineering OS — Mutation Guard Hooks

When `eos` resolves on `PATH`, hooks call `eos guard hook` (fail-closed). The shell wrapper is **fail-open** if `eos` is missing so installs never brick the editor.

Hooks when `eos` is available:

| Hook event | Command | Covers |
|------------|---------|--------|
| `preToolUse` | `eos guard hook` | Write, StrReplace, Delete, ApplyPatch, Shell tool |
| `beforeShellExecution` | `eos guard hook --shell` | Shell redirects and destructive commands |
| `beforeMCPExecution` | `eos guard hook --mcp` | MCP write/upload tools |

All hooks use `"failClosed": false` (Cursor's default). If `eos` is missing or the hook process errors, the edit proceeds. A running `eos guard hook` can still return `permission: deny` during an active governed run. `/feature` does not need these hooks. Omit `hooks.json` if Engineering OS should stay optional.

## Authorization rules

When Engineering OS is **initialized**:

- `.engineering-os/**` → **ALLOW** (artifact planning)
- Application paths → **ALLOW** only when `isImplementationPermitted(run)` is true
- No active run → **DENY** application mutation

When Engineering OS is **not initialized**:

- Guard is **inactive** (unchanged non-EOS behavior)

## Fail-closed guarantees

For mutation requests, the hook **never** returns `{"permission":"allow"}` when:

- stdin/JSON is invalid
- a file mutation tool omits its target path
- EOS is initialized but no active governed run exists
- the critical invariant is not satisfied

Install with `adapters/cursor/README.md`.
