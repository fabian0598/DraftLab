# Changelog

All notable changes are documented here. DraftLab follows the versioning policy in `docs/RELEASING.md`.

## 0.1.0 - 2026-07-27

### Added

- CLI-first interactive Ranked draft workflow with map, ban, pick, team, loadout, and post-game guidance.
- Rank-aware recommendation scoring, complete-draft forecasts, evidence confidence, and documented methodology.
- BrawlTools and BrawlAPI adapters plus the default-on official Ranked collector when a Supercell token is configured.
- Local SQLite profiles, snapshots, analytics, validated backup/restore, and synthetic offline demo data.
- `draftlab init`, `draftlab --version`, `draftlab --doctor`, and packaged configuration example.
- Optional loopback-only React web companion.
- Standalone CLI release archive, SHA-256 checksum, package smoke test, CI, and tag-driven GitHub Release workflow.
- Public-repository licensing, security, privacy, architecture, contribution, and release documentation.

### Security

- Terminal control-character sanitization, strict HTTP request schemas, loopback Host/Origin checks, isolated tests, and fixed backup table/column allowlists.
