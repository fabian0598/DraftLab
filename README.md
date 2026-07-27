<div align="center">

# DraftLab

### A CLI for better bans and picks in Brawl Stars Ranked

[![CI](https://github.com/fabian0598/DraftLab/actions/workflows/ci.yml/badge.svg)](https://github.com/fabian0598/DraftLab/actions/workflows/ci.yml)
[![Node 22+](https://img.shields.io/badge/Node.js-22%2B-45d298?style=flat-square&logo=nodedotjs&logoColor=white)](package.json)
[![MIT License](https://img.shields.io/badge/license-MIT-8b6cf6?style=flat-square)](LICENSE)
[![CLI](https://img.shields.io/badge/interface-CLI-f39a52?style=flat-square)](docs/CLI.md)

</div>

![DraftLab CLI map selection](docs/assets/draftlab-cli.svg)

DraftLab suggests bans and picks for the current Ranked map. I wrote it for myself because I do not follow every balance change, and catching up during a draft is too late. It helps me catch up with the meta and makes Ranked suck less, mostly by making sure my team bans the broken Brawlers before we have to play against them.

It works best with three people on voice chat: one runs DraftLab and enters the draft while the team talks. It helps most at Mythic and above, where banning a broken Brawler or combination can save a whole game. It can still get better, but it is already fast and simple enough for a live draft.

## What it uses

- Map, mode, rank, bans, and visible picks
- Current map-specific meta data, with broader fallbacks when data is thin
- Each player's Power levels and loadout
- Matchups, team composition, likely replies, and personal match history

The loadout score checks Power level, Star Power, Hypercharge, gadget, gears, and Buffies. Brawlers below the Power requirement are locked; missing loadout items lower the score.

```mermaid
flowchart LR
    A["Map + rank"] --> D["Meta evidence"]
    B["Bans + picks"] --> E["Matchups + team fit"]
    C["Power + loadout"] --> F["Playable options"]
    G["Personal history"] --> R["Ranked suggestions"]
    D --> R
    E --> R
    F --> R
```

DraftLab ranks the available options and shows the reason, score, confidence, and evidence quality.

## How a session works

```text
1. LOAD    Use the local snapshot or refresh the available data.
2. TEAM    Choose yourself and up to two teammates. DraftLab loads each roster.
3. MAP     Search for the current map or mode.
4. DRAFT   Enter bans and picks as they happen. The rankings update each time.
5. REVIEW  Optionally compare the finished draft with the latest match.
```

![DraftLab pick recommendations](docs/assets/draftlab-picks.svg)

![DraftLab post-game review](docs/assets/draftlab-review.svg)

## Run it

Requires Node.js 22 or newer.

```bash
git clone https://github.com/fabian0598/DraftLab.git
cd DraftLab
npm ci
npm run cli -- init
npm run cli
```

The included `#DEMO` profile is synthetic, so you can try the full flow without a token. To install the command from the checkout:

```bash
npm run install:cli
draftlab --doctor
draftlab
```

Packaged releases are available on the [Releases page](https://github.com/fabian0598/DraftLab/releases).

## Data

DraftLab uses BrawlTools, the Supercell API, BrawlAPI, and Supercell release notes. It prefers exact-map evidence, then falls back to map type, mode, and overall data. A Supercell API token is optional; with one, DraftLab collects public Ranked battle logs for exact-map observations.

Run `draftlab --doctor` to see what is available locally. Missing use rates stay unknown, and failed refreshes keep the last valid snapshot.

![DraftLab data health check](docs/assets/draftlab-doctor.svg)

Scores and confidence are directional model outputs, not calibrated probabilities. The calculation and its limits are documented in [METHODOLOGY.md](docs/METHODOLOGY.md).

## Contributing

I built DraftLab for myself and am sharing it in case it is useful to other players. Feedback is welcome, especially on bad recommendations, missing matchups, and CLI friction. See [CONTRIBUTING.md](CONTRIBUTING.md).

More detail: [CLI](docs/CLI.md) · [Architecture](docs/ARCHITECTURE.md) · [Privacy](docs/PRIVACY.md) · [Security](SECURITY.md) · [Releases](docs/RELEASING.md) · [Changelog](CHANGELOG.md)

## License

Code is available under the [MIT License](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md).

This is an unofficial fan project. See the [Supercell Fan Content Policy](https://supercell.com/en/fan-content-policy/).
