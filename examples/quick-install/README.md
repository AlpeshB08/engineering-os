# Quick install (sample consumer repo)

From an empty project directory:

```bash
npm install -D feature-delivery-cli
npx eos init
npx eos detect

# Cursor: copy adapter from the installed package
EOS_ROOT="$(npm root)/feature-delivery-cli"
mkdir -p .cursor
cp -R "$EOS_ROOT/adapters/cursor/.cursor" .
chmod +x .cursor/hooks/guard-implementation.sh
cp "$EOS_ROOT/adapters/generic/AGENTS.md" .
cp "$EOS_ROOT/adapters/generic/ENGINEERING_OS.md" .

npx eos validate
npx eos status
```

Global CLI (optional):

```bash
npm install -g feature-delivery-cli
eos init
```

Start a feature in chat or:

```bash
eos feature --context "Add a settings toggle"
```

Uninstall: `npm uninstall feature-delivery-cli`, remove `.cursor/hooks.json` if copied, delete `.engineering-os/` only if you no longer need EOS state.