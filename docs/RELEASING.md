# Releasing

Releases are built from a clean, reviewed tag with Node.js 22 and the committed `package-lock.json`.

## Versioning

DraftLab uses [Semantic Versioning](https://semver.org/):

- Patch (`0.1.1`) releases contain backward-compatible fixes, documentation, or dependency updates.
- Minor (`0.2.0`) releases add features or materially change recommendation methodology. Before `1.0.0`, a minor release may include a documented breaking change.
- Major (`1.0.0`, then `2.0.0`) releases change stable CLI commands, configuration, backup compatibility, or other public contracts incompatibly.

Every release updates `CHANGELOG.md`. A methodology change that can materially reorder recommendations belongs in at least a minor release even if its code API remains compatible. Backup-version changes must either migrate older backups or clearly document why they cannot.

## Release process

1. Update `package.json` version and release notes.
2. Run `npm ci`.
3. Run `npm test`, `npm run build`, and `npm audit --omit=dev --audit-level=high`.
4. Run `npm run package:cli` and `npm run smoke:cli`.
5. Verify the archive checksum from inside `release/`.
6. Commit the version change, create an annotated `v<version>` tag, and push both.
7. The `Release` GitHub Actions workflow repeats validation and publishes the `.tgz` and `.tgz.sha256` files on a GitHub Release.

The packaging script compiles only the CLI dependency graph, pins its native SQLite dependency to the exact lockfile version, excludes the web companion, and writes a SHA-256 checksum. `release/` is intentionally ignored; release assets belong on GitHub Releases, not in Git history.

GitHub Actions repeats install, tests, builds, production audit, packaging, and installation of the resulting archive on pushes and pull requests. Final release assets are rebuilt from the tagged commit rather than copied from a developer workstation.
