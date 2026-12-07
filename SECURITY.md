# Security policy

## Supported versions

| Version | Supported |
| ------- | --------- |
| 1.x     | Yes       |
| < 1.0   | No        |

## Reporting a vulnerability

Please **do not** open public GitHub issues for security problems.

1. Email the maintainers with a private description (or use GitHub **Private vulnerability reporting** if enabled on the repository).
2. Include reproduction steps, impact, and affected versions.
3. Allow reasonable time for a fix before disclosure.

We will acknowledge receipt within a few business days and coordinate a release if needed.

## Scope

- The `feature-delivery-cli` npm package (CLI, shipped adapters, hooks).
- Supply-chain concerns (unexpected network access in install scripts, tarball contents).

Out of scope: your application code, third-party AI hosts, Jira/Figma credentials you configure locally.

## Safe defaults

- The package has **no** lifecycle install scripts.
- Cursor guard hooks **fail-open** when `eos` is missing; they do not write outside the consumer repo.
- When `eos` is present, `eos guard hook` denies paths outside the consumer root.