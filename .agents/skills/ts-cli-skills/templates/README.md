# {{name}}

{{description}}

```bash
{{name}} init
{{name}} set API_URL https://api.example.com
{{name}} get API_URL
```

## Why

- **One config file.** `{{name}}.json` at the project root; nothing global, nothing hidden.
- **Works from any subdirectory.** Commands walk upward to find the config, like git.
- **Machine-readable.** Every command takes `--json` and returns a stable exit code.
- **Single binary.** macOS, Linux, and Windows, Intel and ARM64, no runtime required.

## Install

macOS / Linux (detects OS and CPU, verifies the SHA-256 checksum):

```bash
curl -fsSL https://raw.githubusercontent.com/{{repo}}/main/install.sh | sh
```

Homebrew:

```bash
brew tap {{owner}}/{{name}}
brew trust {{owner}}/{{name}}   # current Homebrew asks before loading a third-party tap
brew install {{name}}
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/{{repo}}/main/install.ps1 | iex
```

Prebuilt binaries for every platform are attached to each
[release](https://github.com/{{repo}}/releases). Build from source with Deno 2.x:

```bash
deno task compile     # writes dist/{{name}}
./dist/{{name}} --version
```

Pin a version with `{{NAME}}_VERSION=0.1.0 sh install.sh`, or change the destination with
`INSTALL_DIR=~/.local/bin`.

## Quick start

```bash
cd my-project
{{name}} init                          # creates {{name}}.json
{{name}} set API_URL https://localhost:3000
{{name}} set LOG_LEVEL debug
{{name}} list
{{name}} get API_URL
{{name}} unset LOG_LEVEL
```

## Commands

| Command             | What it does                             |
| ------------------- | ---------------------------------------- |
| `init`              | Create `{{name}}.json` in this directory |
| `list` (alias `ls`) | List stored keys and values              |
| `get <key>`         | Print one value                          |
| `set <key> [value]` | Create or update a key (`--stdin`)       |
| `unset <key>`       | Remove a key (idempotent)                |

Run `{{name}} help <command>` for options and examples.

### Global flags

- `--json` — machine-readable output
- `--quiet` — suppress informational notes
- `--root <dir>` / `--config <path>` — point at a project explicitly
- `--no-color` — disable ANSI colors
- `--help` / `--version` — work without a project

### Exit codes

| Code | Meaning                       |
| ---- | ----------------------------- |
| 0    | Success                       |
| 1    | Usage error                   |
| 2    | Config problem                |
| 3    | Not found                     |
| 4    | State problem (locked, stale) |
| 5    | IO or permission error        |

## Configuration

```json
{
  "$schema": "./{{name}}.schema.json",
  "version": 1,
  "entries": {
    "API_URL": "https://api.example.com",
    "LOG_LEVEL": "info"
  }
}
```

Paths are resolved relative to `{{name}}.json`; commands search upward from the working directory.
Use `--root` or `--config` to override discovery.

## Development

```bash
deno task test      # unit + in-process + spawned-binary tests
deno task check     # typecheck
deno task lint
deno task fmt
deno task compile
```

Every command is a `Command` subclass in `src/commands/` with its own options, examples, and
`execute()`. Dispatch lives in `src/cli.ts`; `Store` (`src/app.ts`) owns config discovery and atomic
writes. Commands never touch argv or stdout directly, so the same objects can be exposed over MCP
without duplicating logic.

## Releasing

```bash
git tag -a v0.1.0 -m "v0.1.0"
git push origin main && git push origin v0.1.0
```

The tag runs `.github/workflows/release.yml`: tests, six-target compile, `SHA256SUMS`, Homebrew
formula, GitHub release. Push the generated `Formula/{{name}}.rb` to `{{owner}}/homebrew-{{name}}`.

## Status

Early and honest: the command surface and config format are stable enough to use, and the exit codes
are part of the contract. See `CHANGELOG.md` for what changed.
