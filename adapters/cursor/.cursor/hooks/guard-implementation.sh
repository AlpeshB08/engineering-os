#!/usr/bin/env bash
# Engineering OS mutation guard hook for Cursor.
#
# Cursor runs hooks in a non-interactive shell that does not source ~/.zshrc or
# ~/.bashrc, so a version manager (nvm, fnm, asdf, volta) leaves `eos` off PATH even
# though it works in your terminal. When `eos` resolves, enforcement is fail-closed via
# `eos guard hook`. When `eos` cannot be resolved, this wrapper is fail-open (exit 0) so
# npm installs and fresh machines are not locked out of editing; install/link `eos` to
# enable hard enforcement.
set -uo pipefail

find_node() {
  if command -v node >/dev/null 2>&1; then command -v node; return 0; fi
  for candidate in \
    "$HOME/.nvm/versions/node"/*/bin/node \
    "$HOME/.fnm/node-versions"/*/installation/bin/node \
    "$HOME/.volta/bin/node" \
    "$HOME/.asdf/shims/node" \
    /opt/homebrew/bin/node \
    /usr/local/bin/node \
    /usr/bin/node
  do
    [ -x "$candidate" ] && { echo "$candidate"; return 0; }
  done
  return 1
}

# The framework location recorded by `eos init` in the consumer repo.
framework_home_from_state() {
  local state="${CURSOR_PROJECT_ROOT:-$PWD}/.engineering-os/state.json"
  [ -f "$state" ] || return 1
  sed -n 's/.*"framework_home"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$state" | head -1
}

# 1. eos already on PATH.
if command -v eos >/dev/null 2>&1; then
  exec eos guard hook "$@"
fi

# 2. eos installed by a version manager whose shims are not on this PATH.
for candidate in \
  "$HOME/.nvm/versions/node"/*/bin/eos \
  "$HOME/.fnm/node-versions"/*/installation/bin/eos \
  "$HOME/.volta/bin/eos" \
  "$HOME/.asdf/shims/eos" \
  /opt/homebrew/bin/eos \
  /usr/local/bin/eos
do
  [ -x "$candidate" ] && exec "$candidate" guard hook "$@"
done

# 3. Run the CLI directly out of the framework checkout.
NODE_BIN="$(find_node || true)"
if [ -n "$NODE_BIN" ]; then
  for home in "${ENGINEERING_OS_HOME:-}" "$(framework_home_from_state || true)"; do
    [ -n "$home" ] && [ -f "$home/engine/src/cli.js" ] && \
      exec "$NODE_BIN" "$home/engine/src/cli.js" guard hook "$@"
  done
fi

# Fail-open — missing `eos` or a failed lookup must not block the editor.
# Cursor reads stdout. Explicit allow, warning on stderr, exit 0.
echo '{"permission":"allow"}'
cat >&2 <<'EOM'
Engineering OS guard hook: `eos` CLI not found — allowing action (fail-open).

Hard mutation enforcement is inactive. Workflow gates still apply when you run `eos feature`.

To enable fail-closed hooks:

  1. Install the CLI globally:
       npm install -g feature-delivery-cli
     Or link from a checkout:
       cd /path/to/engineering-os && npm link

  2. Ensure `eos` is on PATH in Cursor’s non-interactive shell (version managers often hide it):
       command -v eos

  3. Or set ENGINEERING_OS_HOME to the package root (recorded by eos init in .engineering-os/state.json).

Verify: eos guard implementation --json
Disable hooks locally: remove or rename .cursor/hooks.json
EOM
exit 0
