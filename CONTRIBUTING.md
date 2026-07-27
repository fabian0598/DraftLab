# Contributing

DraftLab’s primary product is the terminal CLI. Changes should preserve the CLI workflow; the web interface is an optional companion.

## Development

Requirements: Node.js 22 or newer and npm.

```bash
npm ci
npm test
npm run build
npm run build:cli
npm run package:cli
```

Tests use an isolated temporary SQLite directory. They must not read or modify `data/`. Browser automation is intentionally not required.

Use `npm run cli` for the terminal workflow and `npm run dev` for the optional web companion. A real Supercell token is optional for most development; never commit `.env`, databases, backups, player information, generated releases, or logs.

## Pull requests

Keep changes focused, add or update tests for behavior changes, and document methodology changes in `docs/METHODOLOGY.md`. Explain new outbound services and their data use in `docs/PRIVACY.md` and `THIRD_PARTY_NOTICES.md`. Do not add scraped or copied strategy-guide content.

By contributing, you agree that your contribution is licensed under the MIT License.
