# Privacy and network behavior

DraftLab stores its working data in local SQLite files. A source checkout defaults to `data/draftlab.sqlite`; a packaged CLI defaults to `$XDG_DATA_HOME/draftlab/draftlab.sqlite` or `~/.local/share/draftlab/draftlab.sqlite`.

## Outbound services

- Supercell API: player profiles, battle logs, and the default official collector when `SUPERCELL_API_TOKEN` is configured.
- BrawlTools: public profile/battle-log fallback, Ranked map metadata, bracket lists, and image URLs.
- BrawlAPI: static map and brawler catalog metadata.
- Supercell website: release notes used to identify the current season-maxed rotation.

The optional web companion also loads brawler/map images directly from the providers’ CDNs in the user’s browser. It does not load Google Fonts or analytics scripts.

## Stored data

SQLite may contain player tags, public profile names, rosters, battle history, teammates, recommendation outcomes, collected public participant tags, and imported CSV data. Backups and CSV exports contain this information in readable form. Treat them as personal data and do not publish them.

API tokens are read from the process environment or `.env`; a packaged CLI reads `.env` from its data directory unless `DRAFTLAB_ENV_FILE` overrides it. Tokens are not returned by the local API or included in backups. DraftLab has no telemetry endpoint.
