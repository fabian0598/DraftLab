# DraftLab

DraftLab is a CLI-first, map-aware Brawl Stars Ranked draft assistant. It ranks picks and bans from exact-map evidence, rank and Power eligibility, visible team compositions, owned equipment, and weighted personal performance. A local web interface is included as an optional companion.

![DraftLab CLI preview](docs/assets/draftlab-cli.svg)

The score, confidence, and complete-draft win probability are model estimates. Their formulas, priors, and limits are documented in [the methodology](docs/METHODOLOGY.md).

## Scope and non-goals

DraftLab is an advisory tool for human players preparing a Ranked draft. The interactive terminal is the primary product; the local web interface is a secondary view over the same model and data.

- It recommends options but never controls, reads, injects into, or modifies the running game.
- It is not a bot, matchmaking tool, cheat, or gameplay automation system.
- Its scores, confidence, and win probability are directional model outputs. They are not empirically calibrated betting probabilities and must not be used for wagering or financial decisions.
- It does not promise a winning outcome or replace player judgment, current patch knowledge, or team communication.
- It does not redistribute third-party strategy guides or build a general-purpose Brawl Stars content archive.

## Install and run the CLI

Requirements: Node.js 22 or newer and npm.

From a source checkout:

```bash
npm ci
npm run cli -- --version
npm run cli -- init
npm run cli
```

To add a `draftlab` command for this checkout:

```bash
npm run install:cli
draftlab --doctor
draftlab
```

For a published release, download `draftlab-cli-<version>.tgz` and its checksum from GitHub Releases:

```bash
shasum -a 256 -c draftlab-cli-0.1.0.tgz.sha256
npm install --global ./draftlab-cli-0.1.0.tgz
draftlab init
draftlab --doctor
draftlab
```

The terminal flow chooses a data source and team, then remains in a map-by-map match loop. Type to search maps, bans, or picks and use Tab to move through matches and teammates. At the map prompt, `:team` changes players, `:data` reloads sources, `:refresh` updates ranks/loadouts, `:maxed` manages season-maxed brawlers, and `:quit` exits.

Packaged CLI data lives under `$XDG_DATA_HOME/draftlab` or `~/.local/share/draftlab`. A source checkout uses `data/`. Set `DRAFTLAB_DATA_DIR` to override either.

## Configuration and collector

Copy the example environment file if you want local configuration:

```bash
cp .env.example .env
```

`SUPERCELL_API_TOKEN` is optional for BrawlTools-backed profile use. When configured, the official Ranked collector is enabled by default: it polls queued public battle logs, deduplicates explicit Ranked battles, discovers participants, and derives exact-map win and observed-use rates. Set `COLLECTOR_ENABLED=false` only when you deliberately need to stop it.

No token or player data is committed. The initial `#DEMO` profile and bundled history are synthetic demo fixtures, not live evidence.

## Data sources

- **BrawlTools** supplies public profile fallback data, active-map metadata, bracket top-brawler lists, and image CDN URLs. Top lists are treated as bounded priors because per-brawler samples and pick rates are not published there.
- **Supercell API** supplies player/battle data when a token is present and powers the default official collector.
- **BrawlAPI** supplies static map and brawler catalog metadata.
- **Supercell release notes** supply the automatic season-maxed rotation.

DraftLab does not integrate with Fandom or copy strategy-guide content. See [privacy and network behavior](docs/PRIVACY.md) and [third-party notices](THIRD_PARTY_NOTICES.md).

## Optional web companion

The web application is secondary to the CLI and remains isolated under `src/` plus the localhost API in `server/index.ts`.

```bash
npm run dev
```

Open `http://127.0.0.1:5173`. For a production-style local build:

```bash
npm run build
npm start
```

Then open `http://127.0.0.1:3100`. The API binds to loopback and rejects non-loopback Host and Origin values; it is not designed to be exposed on the internet.

## Development and releases

```bash
npm test
npm run build
npm run build:cli
npm run package:cli
```

Tests use temporary SQLite storage and do not need Playwright or another browser. GitHub Actions runs these checks automatically for pushes and pull requests, audits production dependencies, installs the generated archive, runs `draftlab --doctor`, and uploads the archive for review. A tag matching `v*` triggers the release workflow and publishes the archive and checksum on GitHub Releases.

Further documentation:

- [CLI guide](docs/CLI.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Methodology](docs/METHODOLOGY.md)
- [Privacy](docs/PRIVACY.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Release process](docs/RELEASING.md)
- [Changelog](CHANGELOG.md)

## License and fan-content notice

The source code is licensed under the [MIT License](LICENSE). Third-party names, marks, artwork, hosted assets, and data are not covered by that license.

This material is unofficial and is not endorsed by Supercell. For more information see Supercell's Fan Content Policy: [www.supercell.com/fan-content-policy](https://supercell.com/en/fan-content-policy/).
