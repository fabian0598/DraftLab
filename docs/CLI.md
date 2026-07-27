# DraftLab CLI

DraftLab is a map-aware Brawl Stars Ranked draft assistant for an interactive terminal. It ranks picks and bans using map evidence, rank and Power eligibility, the visible draft, owned loadouts, team roles, and weighted personal history.

Requires Node.js 22 or newer.

```bash
draftlab --version
draftlab init
draftlab --doctor
draftlab
```

`draftlab init` creates a configuration file without replacing an existing one. Use `draftlab init --force` only when you intentionally want to restore the example defaults.

## Install a release archive

Download `draftlab-cli-<version>.tgz` and its `.sha256` file from GitHub Releases, verify the checksum, then install:

```bash
npm install --global ./draftlab-cli-0.1.0.tgz
draftlab --doctor
draftlab
```

The archive includes `config.example`. Provide configuration through your shell or run `draftlab init` to create `.env` inside the packaged data directory. `SUPERCELL_API_TOKEN` is optional for BrawlTools-backed profile use, but enables the official collector. The collector runs by default whenever the token is configured. Set `DRAFTLAB_ENV_FILE` to use another environment file.

Inside the map prompt, use `:team`, `:data`, `:refresh`, `:maxed`, or `:quit`. Run `draftlab --help` for a reminder.

Packaged data defaults to `$XDG_DATA_HOME/draftlab` or `~/.local/share/draftlab`; set `DRAFTLAB_DATA_DIR` to override it.

This material is unofficial and is not endorsed by Supercell. For more information see Supercell's Fan Content Policy: [www.supercell.com/fan-content-policy](https://supercell.com/en/fan-content-policy/).
