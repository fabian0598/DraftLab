<div align="center">

# DraftLab

### Stop tab-hopping. Start drafting with a reason.

**A fast, explainable, CLI-first Ranked draft assistant for Brawl Stars.**

[![CI](https://github.com/fabian0598/DraftLab/actions/workflows/ci.yml/badge.svg)](https://github.com/fabian0598/DraftLab/actions/workflows/ci.yml)
[![Node 22+](https://img.shields.io/badge/Node.js-22%2B-45d298?style=flat-square&logo=nodedotjs&logoColor=white)](package.json)
[![MIT License](https://img.shields.io/badge/license-MIT-8b6cf6?style=flat-square)](LICENSE)
[![CLI first](https://img.shields.io/badge/experience-CLI%20first-f39a52?style=flat-square)](docs/CLI.md)
[![No automation](https://img.shields.io/badge/gameplay-0%25%20automation-3cc8e7?style=flat-square)](#things-it-proudly-does-not-do)

</div>

![DraftLab CLI preview](docs/assets/draftlab-cli.svg)

<div align="center">

`MAP LOCKED` → `DRAFT READ` → `THREE EXPLAINED OPTIONS` → `YOUR CALL`

</div>

## Why I built this

The worst time to open five tier lists is when the draft timer is already running.

I wanted one answer that was fast enough to use mid-draft, but smart enough to know that the “best brawler” is not just the one sitting at the top of a generic list. It depends on the map, the rank, who has already been picked, who might answer next, what my team needs, what I actually own, and whether my own history says I can make the pick work.

And because I live in the terminal, I wanted the experience to feel native there: type a map, build the board, get a recommendation, understand *why*, and move on.

That became DraftLab.

> **DraftLab is not a magic oracle.** It is the calm second screen I wanted beside a chaotic Ranked draft.

## The 10-second pitch

DraftLab combines:

- 🗺️ **Exact-map and fallback meta evidence**
- 🧠 **Visible matchup and likely-reply pressure**
- 🤝 **Team-role fit and lane coverage**
- 🎒 **Your Power levels, loadout, Hypercharge, gears, and Buffies**
- 📈 **Time-weighted personal match history**
- 🛡️ **Rank rules, pick order, bans, and Power eligibility**

Then it returns three options with scores, confidence, evidence quality, strengths, and warnings—instead of handing you a context-free tier list.

## Where it is really good

| Draft moment | What DraftLab does well |
|---|---|
| **The map appears** | Narrows evidence to the exact map, then falls back honestly through map archetype, mode, and overall evidence. |
| **You have first pick** | Rewards resilient picks and checks the most likely high-priority replies before calling something “safe.” |
| **Two enemies are visible** | Shifts toward direct counters and shows which enemy matchup creates the clearest edge. |
| **Your comp looks awkward** | Detects repeated roles, missing coverage, and stronger complementary pairings. |
| **A meta pick is underleveled** | Separates global strength from what is actually legal and playable on your account. |
| **The data is thin** | Shrinks toward neutral priors, lowers confidence, labels the fallback, and warns instead of bluffing. |
| **You play with friends** | Uses each teammate’s public roster and the actual ally queue slot when recommending for that player. |
| **You want to improve, not only win the draft** | Compares recommendations with local match history and highlights maps, brawlers, and habits worth reviewing. |

![DraftLab pick recommendations](docs/assets/draftlab-picks.svg)

<div align="center">

*A representative pick board: playable options rise, ineligible ones explain why they are locked.*

</div>

## How it thinks

```mermaid
flowchart LR
    A["Map + mode + rank"] --> E["Evidence blender"]
    B["Bans + visible picks"] --> M["Matchup model"]
    C["Player inventory"] --> L["Eligibility + loadout"]
    D["Personal history"] --> P["Bayesian personal signal"]
    E --> R["Pick / ban ranking"]
    M --> R
    L --> R
    P --> R
    R --> O["3 explained options"]
    O --> H["Human decides"]
```

The model favors evidence with the closest context, but it never quietly invents missing information. BrawlTools top lists are bounded priors—not fake observations. Unknown pick rates stay unknown. Tiny personal samples are time-decayed and Bayesian-shrunk so one lucky match cannot hijack the board.

The displayed score, confidence, and complete-draft win probability are directional model outputs. The formulas, weights, priors, and limitations are documented in the [methodology](docs/METHODOLOGY.md).

## A draft in five moves

```text
1. LOAD   Choose the local snapshot, refresh BrawlTools, or blend official observations.
2. TEAM   Pick yourself and up to two teammates.
3. MAP    Type a map or mode; Tab cycles the matching pool.
4. DRAFT  Add bans and picks; recommendations update with the board.
5. LEARN  Optionally review the latest game and your longer-term Ranked patterns.
```

Inside the map prompt:

| Command | Action |
|---|---|
| `:team` | Change the selected players |
| `:data` | Reload map and meta sources |
| `:refresh` | Refresh player ranks and loadouts |
| `:maxed` | Manage season-maxed brawlers |
| `:quit` | Leave with dignity |

![DraftLab post-game review](docs/assets/draftlab-review.svg)

<div align="center">

*The draft does not disappear after Enter—DraftLab can turn the latest result into something worth learning from.*

</div>

## Try it

Requirements: **Node.js 22+** and npm.

```bash
git clone https://github.com/fabian0598/DraftLab.git
cd DraftLab
npm ci
npm run cli -- init
npm run cli
```

The repository starts with a clearly labeled synthetic `#DEMO` profile, history, and baseline, so you can explore without a token or personal data.

To install a `draftlab` command from the source checkout:

```bash
npm run install:cli
draftlab --version
draftlab --doctor
draftlab
```

<details>
<summary><strong>Install a packaged GitHub Release</strong></summary>

Download `draftlab-cli-<version>.tgz` and its `.sha256` file from [GitHub Releases](https://github.com/fabian0598/DraftLab/releases), then:

```bash
shasum -a 256 -c draftlab-cli-0.1.0.tgz.sha256
npm install --global ./draftlab-cli-0.1.0.tgz
draftlab init
draftlab --doctor
draftlab
```

The release archive contains the compiled CLI—not React, Vite, Fastify, or the web application.

</details>

## Configuration without ceremony

```bash
draftlab init
```

`draftlab init` creates a private configuration file from the packaged example and refuses to replace it unless you explicitly pass `--force`.

`SUPERCELL_API_TOKEN` is optional for BrawlTools-backed profile use. When configured, the official Ranked collector runs by default: it polls queued public battle logs, keeps only explicit Ranked battles, deduplicates them, discovers participants, and derives exact-map win and observed-use rates.

Packaged data lives under `$XDG_DATA_HOME/draftlab` or `~/.local/share/draftlab`. A source checkout uses `data/`. Set `DRAFTLAB_DATA_DIR` or `DRAFTLAB_ENV_FILE` when you want different locations.

## Evidence, with receipts

| Source | What it contributes | What DraftLab refuses to pretend |
|---|---|---|
| **BrawlTools** | Public player fallback, active maps, bracket top-brawler lists, hosted images | Its lists do not expose per-brawler sample counts or pick rates, so DraftLab does not invent them. |
| **Supercell API** | Player profiles, battle logs, and the independent official collector | A token is optional and stays in the local process. |
| **BrawlAPI** | Static map and brawler catalog metadata | Catalog equipment is never treated as player ownership. |
| **Supercell release notes** | Automatic season-maxed rotation | The last valid rotation survives a failed refresh; manual overrides remain available. |

Snapshots are immutable, failed refreshes retain the previous valid evidence, and `draftlab --doctor` shows exactly what is—or is not—available.

![DraftLab doctor data health check](docs/assets/draftlab-doctor.svg)

<div align="center">

*A representative health check. No mystery database, no silent source blending, no “trust me” status light.*

</div>

## Bonus track: the web companion

The terminal is the main product. The React interface is an optional local companion over the same model and SQLite data.

```bash
npm run dev
```

Open `http://127.0.0.1:5173`.

For a production-style local build:

```bash
npm run build
npm start
```

The server binds to `127.0.0.1`, validates request bodies and parameters, and rejects non-loopback Host and Origin values. It is not designed to be exposed as a public web service.

## Things it proudly does not do

- ❌ It does not control, read from, inject into, or modify the running game.
- ❌ It is not a bot, cheat, matchmaking service, or gameplay automation tool.
- ❌ It does not promise wins or replace patch knowledge, mechanics, communication, or judgment.
- ❌ It does not present model output as an empirically calibrated betting probability.
- ❌ It does not support wagering or financial decision-making.
- ❌ It does not scrape or redistribute third-party strategy guides.

DraftLab recommends. **You draft.**

## Built to be inspectable

```bash
npm test
npm run build
npm run package:cli
npm run smoke:cli
```

The test suite uses isolated temporary SQLite storage. GitHub Actions installs from the lockfile, tests, builds both products, audits production dependencies, packages the CLI, installs the resulting archive, and runs `draftlab --doctor`. Tags matching `v*` rebuild and publish the archive plus its checksum through GitHub Releases.

## Want to poke around?

- [CLI guide](docs/CLI.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Recommendation methodology](docs/METHODOLOGY.md)
- [Privacy and network behavior](docs/PRIVACY.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Release process](docs/RELEASING.md)
- [Changelog](CHANGELOG.md)

Issues and thoughtful pull requests are welcome. If you change a model weight, prior, threshold, or matchup rule, bring a test and update the methodology—future us will be grateful.

## License and fan-content notice

The source code is available under the [MIT License](LICENSE). Third-party names, marks, artwork, hosted assets, and data are not covered by that license. See [third-party notices](THIRD_PARTY_NOTICES.md).

This material is unofficial and is not endorsed by Supercell. For more information see Supercell's Fan Content Policy: [www.supercell.com/fan-content-policy](https://supercell.com/en/fan-content-policy/).
