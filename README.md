# openenv

Safe CRUD for local `.env` files, designed to be driven by agents as comfortably as by humans.

`openenv` keeps your environment files in one place, encrypts the ones you mark sensitive, and gives
every secret exactly one safe path into a process: the child process's environment. Nothing is
printed unless you ask for it.

```bash
openenv list                       # what env files exist, and what state they are in
openenv set .env API_URL https://api.example.com
printf '%s' "$TOKEN" | openenv set .env.production API_TOKEN --stdin
openenv exec .env.production -- npm run deploy
```

## Local GUI

Run `openenv gui` and open the private link it prints. Use `openenv gui --root ./my-project` to
select a different existing directory. The default is the nearest OpenEnv project or the current
directory. Keep the terminal running. Press Ctrl+C to stop the loopback server and invalidate the
link. To reload, reopen the original link.

The sidebar shows only unregistered files that match the `.env*` glob in your project, including
dotfiles. Select one or more of them and choose **Import selected files** to encrypt and register
them all at once; the plaintext originals are removed when they still match what was read. If a
plaintext file is changed during import or cannot be removed, the page lists it and offers **Retry
plaintext cleanup**, which removes only unchanged copies of the imported snapshot. Cleanup retries
carry a token from that snapshot, so a file later recreated by `openenv set` and
`openenv
materialize` is kept. Staged cleanup copies (`.openenv-cleanup-*.tmp`) are listed when the
page reloads and recovered on retry. An interrupted import whose `.enc` output matches the plaintext
is resumed; an unrelated `.enc` file blocks the import and the page names the file to remove. You
can also enter a folder relative to the project root (for example `api`) and a filename such as
`.env` or `.env.production` and add key/value pairs; **Use project root** clears the folder.
**Encrypt and save** registers the path in `openenv.json` and writes only encrypted values to
`<path>.enc`. On first use in a new project it creates a local `.openenv.key` and adds it to
`.gitignore`. Back up this key privately. Anyone with the key and ciphertext can recover the values.
Use only trusted projects and avoid concurrent edits. If saving fails, check permissions and the
project key, inspect `openenv list` for a missing file, then retry. An interrupted setup may leave a
key without a config. To reuse that key, unset `OPENENV_PASSPHRASE` before recovery. The init
command does not inherit the GUI's project selection. Run
`openenv init --root ./my-project --sensitive .env` with the same root you selected, or change into
that directory and run `openenv init --sensitive .env` there.

After recovery, change `secrets.keySource` from `"auto"` to `"keyfile"` in that project's
`openenv.json` before adding secrets. In auto mode, a set `OPENENV_PASSPHRASE` takes priority. Files
encrypted with that passphrase require it even if you have the key backup.

For example, after saving in the api folder, have your agent run `openenv exec api/.env -- npm test`
from the root. The GUI never returns saved values to the page. The child process can read them.
Existing projects need a project-level key filename and noninteractive credentials (set
OPENENV_PASSPHRASE before starting if required). Use the CLI for plaintext migration and custom
encrypted paths.

Selecting a registered file in the sidebar lists its key **names** (never values). Each name has
**Replace** (prefills the key so you can type a new value) and **Delete**. Saving a key that already
exists asks for confirmation first, and the result reports how many keys were added and replaced. You
can also paste a whole `.env` into **Paste a whole .env** and choose **Fill fields from paste**, or paste
a `KEY=value` line into any Key box, to fill the fields. Parsing happens in the browser, handles
comments, `export`, quotes and multiline quoted values, and the text is cleared once parsed.

## Why

Agents are useful at exactly the moment they need an API key, a database URL, or a deploy token —
and that is also the moment they are most likely to paste a secret into a transcript. `openenv`
splits the difference:

- **Sensitive files are encrypted at rest** (AES-256-GCM, PBKDF2-SHA256 key derivation). Reading
  `.env.production.enc` gives you ciphertext, not a password.
- **Values are masked by default.** `openenv get` on a sensitive file prints `sk-••••••••••••3f9a`
  unless you explicitly pass `--reveal`.
- **`openenv exec` never prints anything.** Secrets go from the vault into the child process
  environment.
- **Values are written on stdin**, never on the command line, so they stay out of shell history and
  process listings.
- **Every command returns structured JSON** with `--json` and a stable exit code.

## Install

macOS and Linux, one command (detects OS and CPU, verifies the SHA-256 checksum):

```bash
curl -fsSL https://raw.githubusercontent.com/aadilmallick/openenv-cli/main/install.sh | sh
```

Homebrew:

```bash
brew tap aadilmallick/openenv
brew trust aadilmallick/openenv   # Homebrew asks before loading third-party taps
brew install openenv
```

Prebuilt binaries for macOS, Linux, and Windows (Intel and ARM64) are attached to every
[release](https://github.com/aadilmallick/openenv-cli/releases). Or build from source with Deno 2.x:

```bash
deno task compile        # writes dist/openenv
./dist/openenv --version
```

Update an installed binary with `openenv upgrade`, or pin a version with
`OPENENV_VERSION=0.3.0 sh install.sh`. Change the target directory with `INSTALL_DIR=~/.local/bin`.
With Homebrew, use `brew upgrade openenv` instead of `openenv upgrade`.

## Quick start

```bash
cd my-project
openenv init                                  # openenv.json + .env + .openenv.key
openenv set .env API_URL https://localhost:3000
openenv add .env.production --sensitive --tag prod
printf '%s' "$DATABASE_URL" | openenv set .env.production DATABASE_URL --stdin
openenv exec .env.production -- npm run migrate
```

`openenv init` writes `.openenv.key` and adds it to `.gitignore`. Keep that file out of version
control; it is the local decryption key.

## Commands

| Command                    | What it does                                                            |
| -------------------------- | ----------------------------------------------------------------------- |
| `init`                     | Create `openenv.json`, register env files, create the local key file    |
| `add <file>`               | Register an env file (`--sensitive` encrypts existing contents)         |
| `remove <file>`            | Unregister an env file (`--delete` also removes its files)              |
| `list`                     | Registered files with sensitivity, key count, status, tags              |
| `keys [file]`              | Variable names only, never values                                       |
| `get <file> <key>`         | Print one value; sensitive values are masked unless `--reveal`          |
| `has <file> <key>`         | Exit `0` if the key exists, `3` if not; prints nothing secret           |
| `set <file> <key> [value]` | Create or update a key; omit the value to read stdin                    |
| `unset <file> <key>`       | Delete a key                                                            |
| `source <file>`            | Print `export` lines for `eval "$(openenv source .env)"`                |
| `exec <file> -- <cmd...>`  | Run a program with the env file loaded                                  |
| `encrypt <file>`           | Turn an existing plaintext env file into an encrypted one               |
| `materialize <file>`       | Write a plaintext copy for tools that need one (`--reveal` for secrets) |
| `mcp`                      | Serve the same operations over MCP on stdin/stdout                      |
| `upgrade [version]`        | Replace the openenv binary with the latest release (verifies SHA-256)   |

Run `openenv help <command>` for options and examples.

### Flags

- `--json` — machine-readable output
- `--reveal` — print real values from sensitive files (never use this from an agent)
- `--quiet` — suppress notes
- `--root <dir>` / `--config <path>` — point at a project explicitly
- `--no-color` — disable ANSI colors

### Exit codes

| Code | Meaning                                                |
| ---- | ------------------------------------------------------ |
| 0    | Success                                                |
| 1    | Usage error, or `source` refused to print secrets      |
| 2    | Config problem                                         |
| 3    | Not found (unknown env file or key, or `has` = false)  |
| 4    | Vault problem (missing key material, wrong passphrase) |
| 5    | IO or permission error                                 |

## Configuration

`openenv.json` lives at the project root; the directory holding it is the base for every `filepath`.
Commands search upward from the working directory, so they work from subdirectories too.

```json
{
  "$schema": "./openenv.schema.json",
  "version": 1,
  "defaultEnvFile": ".env",
  "secrets": {
    "keySource": "auto",
    "keyFile": ".openenv.key",
    "kdfIterations": 210000
  },
  "output": {
    "maskCharacter": "•",
    "maskKeepStart": 3,
    "maskKeepEnd": 4
  },
  "envFiles": [
    {
      "filepath": ".env",
      "sensitive": false,
      "description": "Local development defaults",
      "tags": ["dev"]
    },
    {
      "filepath": ".env.production",
      "sensitive": true,
      "encryptedPath": ".env.production.enc",
      "description": "Production secrets",
      "tags": ["prod"],
      "requiredKeys": ["DATABASE_URL"]
    }
  ]
}
```

| Field                      | Meaning                                                              |
| -------------------------- | -------------------------------------------------------------------- |
| `defaultEnvFile`           | Used when a command omits `<file>`                                   |
| `envFiles[].filepath`      | Path relative to `openenv.json`; must stay inside the project        |
| `envFiles[].sensitive`     | Encrypt at rest and mask output                                      |
| `envFiles[].encryptedPath` | Envelope location, defaults to `<filepath>.enc`                      |
| `envFiles[].requiredKeys`  | Keys `openenv list` reports as missing                               |
| `secrets.keySource`        | `auto` (env, then key file, then prompt), `keyfile`, or `passphrase` |
| `secrets.keyFile`          | Local key file, gitignored by `init`                                 |
| `secrets.kdfIterations`    | PBKDF2 iterations for new envelopes                                  |
| `output.*`                 | How masked values are rendered                                       |

Only paths relative to the project root are accepted; absolute paths and `..` are rejected.

## Security model

Sensitive files are stored as a JSON envelope:

```json
{
  "openenv": 1,
  "alg": "AES-GCM",
  "kdf": "PBKDF2-SHA256",
  "iterations": 210000,
  "salt": "...",
  "iv": "...",
  "ciphertext": "...",
  "createdAt": "2026-01-01T00:00:00.000Z"
}
```

Key material is resolved in this order:

1. the `OPENENV_PASSPHRASE` environment variable,
2. the local key file (`secrets.keyFile`),
3. an interactive hidden prompt (TTY only).

`auto` tries the passphrase first and falls back to the key file, so a stale `OPENENV_PASSPHRASE`
does not lock you out. Envelopes store their own salt and iteration count, so existing files keep
opening after you raise the cost.

What this protects against: plaintext secrets on disk, agents or tools that read files, accidental
commits of the env file, log scraping, and shoulder-surfing output. What it does not protect
against: an attacker who has both the encrypted file and the key material. A committed key file is
as good as a committed password, which is why `init` gitignores it. For shared repositories, use
`keySource: "passphrase"` and keep the passphrase out of the repo.

## SDK

The same core is exported for programmatic use:

```ts
import { OpenEnv } from "openenv";

const env = await OpenEnv.load(); // finds openenv.json upward
await env.apply(); // decrypt + Deno.env.set(default file)

const token = await env.get(".env", "API_TOKEN"); // real value
const preview = await env.getMasked(".env", "API_TOKEN"); // safe to log

await env.set(".env", "FEATURE_FLAG", "on");
await env.unset(".env", "FEATURE_FLAG");

const code = await env.exec(".env.production", "npm", ["run", "deploy"]);
```

`get()` and `all()` return real values; `getMasked()`, `allMasked()`, `toJSON()`, and
`console.log(env)` only ever show metadata. Loading is non-interactive by default: if key material
is missing, you get a clear `VaultError` instead of a hung prompt.

## Agent skill

`skills/openenv-skill/SKILL.md` teaches safe CLI workflows, and `skills/openenv-sdk/SKILL.md` covers
programmatic use of the SDK.

`.agents/skills/ts-cli-skills/` is the generalized version of how this project was built: an
idea-to-production workflow for any TypeScript/Deno CLI, with the command pattern, testing strategy,
cross-platform rules, release workflow, installers, docs, landing page theme, and Remotion video —
plus a `new-cli.ts` scaffolder that writes the whole tree in one command.

## MCP server

`openenv mcp` runs a local Model Context Protocol server over stdio, so an agent can read and write
env files through tools instead of shelling out (or, worse, opening the files):

```bash
openenv mcp
```

Register it with an MCP client:

```json
{
  "mcpServers": {
    "openenv": { "command": "openenv", "args": ["mcp"] }
  }
}
```

Tools: `list_env_files`, `keys`, `has`, `get_masked`, `set`, `unset`, `exec`. There is deliberately
no tool that returns an unmasked value; `exec` is the only way a secret reaches a process, and it
never prints.

## Site

`site/` is a single static page with no build step. Deploy it with the Netlify CLI:

```bash
netlify deploy --prod --dir=site --no-build
```

## Development

```bash
deno task test      # unit + end-to-end CLI tests
deno task check     # typecheck
deno task lint
deno task fmt
```

Layout: every CLI command is a `Command` subclass in `src/commands/` with its own options, examples,
and `execute()`. Dispatch lives in `src/cli.ts`; `Project` (`src/project.ts`) owns config,
encryption, and file IO. Because commands never touch argv parsing or terminal IO directly, the same
objects can be exposed over MCP without duplicating logic.

## Status

Done: CLI, encryption, SDK, tests, agent skill, cross-platform releases, curl and Homebrew installs,
local MCP server, the [landing page](https://openenv-cli.netlify.app), and a launch video in
`video/` (`cd video && npx remotion render Launch out/openenv-launch.mp4`).

Next: whatever the next contributor needs.
