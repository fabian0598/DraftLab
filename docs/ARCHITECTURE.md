# Architecture

DraftLab is a CLI-first Node.js application. The optional React interface is a companion that uses the same core data and recommendation modules.

## Repository boundaries

- `server/cli.ts`: interactive terminal product.
- `server/scoring.ts`, `server/meta.ts`, `server/matchups.ts`: shared recommendation and forecast logic.
- `server/db.ts`: local SQLite persistence and validated backup/restore.
- `server/sync.ts`, `server/brawltools.ts`, `server/collector.ts`: outbound data adapters.
- `server/index.ts`: localhost-only HTTP API for the optional web companion.
- `shared/`: types and output sanitization shared by Node and React.
- `src/`: optional React/Vite web companion.
- `scripts/package-cli.mjs`: creates the standalone CLI release archive without web dependencies.

The CLI release contains compiled `server/` and `shared/` files plus `better-sqlite3`. It does not contain React, Fastify, Vite, browser tests, or web assets.

## Data flow

API adapters normalize and sanitize upstream values before persistence. SQLite holds profiles, inventory, map catalogs, immutable evidence snapshots, observed Ranked battles, and draft outcomes. Recommendation logic reads a snapshot and produces a deterministic ranking for the supplied draft state. The official collector is enabled by default when `SUPERCELL_API_TOKEN` exists.

The CLI stores packaged-install data under `$XDG_DATA_HOME/draftlab` or `~/.local/share/draftlab`. A source checkout uses `data/` unless `DRAFTLAB_DATA_DIR` overrides it. Tests always override this with a temporary directory.

## Trust boundaries

External API values and restored backups are untrusted. Terminal-visible text is stripped of control characters. Backup table and column names come from a fixed allowlist. The companion HTTP server binds to loopback and validates Host, Origin, bodies, route parameters, and analytics filters.
