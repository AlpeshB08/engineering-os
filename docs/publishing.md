# Publishing to npm

## Preflight

```bash
npm ci
npm run validate
npm test
npm audit --audit-level=high
npm pack --dry-run
npm publish --dry-run
```

Review the pack list: no `**/*.test.js`, no `engine/test/`.

## Publish

```bash
npm login   # account with 2FA
npm publish --access public
# Provenance (optional): use GitHub Actions publish job with OIDC, not local CLI
```

GitHub Actions (`.github/workflows/ci.yml`) publishes on **GitHub Release published** when `NPM_TOKEN` is configured.

## Package name

Published package name: **`feature-delivery-cli`** (`engineering-os` and scoped variants were taken on npm).

## Consumer install

See [examples/quick-install/README.md](../examples/quick-install/README.md).