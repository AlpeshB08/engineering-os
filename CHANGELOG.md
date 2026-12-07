# Changelog

All notable changes to this project are documented here.

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.0.0] - 2026-12-07

### Added

- First public npm release as `feature-delivery-cli` (`eos`, `eos-mcp` binaries).
- `/feature` workflow: intake → clarification → testing strategy → test cases → implement → Figma parity → static analysis → manual QA → regression → verify → review → deliver.
- Cursor adapter (rules, `/feature` command, mutation guard hooks).
- Agent skill stub under `adapters/skill/`.
- Publishing docs: `examples/quick-install`, `SECURITY.md`, provenance-ready `publishConfig`.

### Changed

- Cursor guard wrapper **fail-open** when `eos` is not on `PATH` (fail-closed only after `eos` resolves).
- Consumer `validate` accepts `free_text` clarification decisions with empty `options`.

### Security

- npm `files` whitelist plus `.npmignore` excludes `**/*.test.js` and `engine/test/` from the tarball.
- No `postinstall` / `preinstall` / `prepare` scripts.

[1.0.0]: https://github.com/AlpeshB08/engineering-os/releases/tag/v1.0.0