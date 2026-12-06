---
name: openenv-skill
description: Use the OpenEnv CLI to discover, check, update, encrypt, and consume project environment variables without exposing secrets. Use whenever a shell-driven task needs an API key, token, database URL, or configuration from an OpenEnv-managed env file, even if the user does not explicitly ask for OpenEnv.
---

# OpenEnv CLI

Use OpenEnv to work with registered environment files without exposing secrets in the conversation,
terminal output, shell history, or process arguments.

## Safety rules

1. Never read or edit `.env` files, encrypted files, or `openenv.json` directly.
2. Never use `--reveal` or print a secret value. If a person needs to see one, ask them to run the
   command themselves.
3. Never pass a secret as a command-line argument. Pipe it to `openenv set --stdin`.
4. Use `openenv exec` to provide values to a program; do not copy secrets into commands or logs.
5. Never read, print, commit, or overwrite encryption key material. For an existing vault, have the
   owner restore the original key; creating a new key cannot unlock existing ciphertext.
6. Do not use `source`, `printenv`, environment dumps, shell tracing (`set -x`), or secret-logging
   programs to bypass these rules. `exec` does not redact the child program's output.

## Check availability

Run `openenv --version` and `openenv help <command>` to check the installed interface. If the binary
is missing, use a release from https://github.com/aadilmallick/openenv-cli/releases or build this
repository with Deno 2.x: `deno task compile`, then use `./dist/openenv` instead of `openenv`. From
a source checkout, `deno task dev --version` also runs the CLI without compiling it. Do not assume
an npm CLI package exists.

## Find and check variables

Run commands from the project directory; OpenEnv searches upward for `openenv.json`.

```sh path=null start=null
openenv list --json
openenv keys .env.production --json
openenv has .env.production API_TOKEN
```

`list` shows registered files, sensitivity, status, and key counts. Status can be `ok`, `empty`,
`missing`, `locked`, `unencrypted`, or `materialized`. Use the exact `filepath` reported by `list`;
`list --json` returns an object with `root`, `config`, `defaultEnvFile`, and an `envFiles` array.
`keys` may omit the file to use the default. Commands such as `get`, `has`, `set`, `unset`, and
`exec` require an explicit file argument, even when a default is configured. `keys` lists names
only. `has` prints no value and exits `0` when a key exists or `3` when it does not.

## Use values

Prefer running the target program with the env file:

```sh
openenv exec .env.production -- npm run deploy
openenv exec .env -- node scripts/check-db.js
```

OpenEnv passes the values in the child process environment, inherits its standard input/output, and
returns the child process exit code. Put CLI flags before `--`; everything after it belongs to the
child. Env-file values override inherited variables. `--no-inherit` selects a minimal base in
OpenEnv, but the current implementation does not set Deno's `clearEnv`, so do not rely on it as an
environment-isolation boundary. To check a value without displaying it:

```sh
openenv exec .env.production -- sh -c 'test -n "$API_TOKEN" && echo token-present'
```

## Add, change, or remove values

For secrets, get the value from the user or an approved secret source and pipe it through stdin:

```sh
printf '%s' "$NEW_TOKEN" | openenv set .env.production API_TOKEN --stdin
```

`NEW_TOKEN` above must already be supplied securely; never assign a literal secret in a generated
command or print its contents. Disable shell tracing before handling it. Never put a secret directly
in the command. Positional values are appropriate only for non-secret settings:

```sh
openenv set .env API_URL https://api.example.com
openenv unset .env.production OLD_TOKEN
```

`set` does not echo the value. With `--stdin`, OpenEnv strips one trailing newline.

## Register and migrate files

```sh
openenv init
openenv add .env.local
openenv add .env.production --sensitive
openenv add .env.legacy
openenv encrypt .env.legacy
openenv remove .env.local
```

Use `init` only for a new project; never use `init --force` to repair a vault. `init` creates the
project config and local key file, and adds the key file to `.gitignore`. `add --sensitive` encrypts
existing contents and removes the plaintext copy. `remove` unregisters a file but keeps it unless
`--delete` is supplied. Do not materialize a plaintext file unless the user specifically requests
it; warn that it must not be committed. Registered filepaths are relative to the directory
containing `openenv.json`; absolute paths and `..` are rejected. Use `--root` or `--config` to
locate the project, not to change a registered path.

## Value previews and MCP

Prefer `has` and `keys` over value previews. `get` masks only files marked sensitive; it prints the
real value for a non-sensitive file, even with `--json`. Masking is not a guarantee that a
misclassified plaintext file is safe.

If an OpenEnv MCP server is already available, prefer its tools: `list_env_files`, `keys`, `has`,
`get_masked`, `set`, `unset`, and `exec`. `openenv mcp` starts the stdio server. `get_masked` also
returns plaintext for non-sensitive files. Do not put new secret values into tool arguments visible
in a transcript; use the CLI stdin workflow instead.

## Exit codes and troubleshooting

| Code | Meaning                                                |
| ---- | ------------------------------------------------------ |
| 0    | Success                                                |
| 1    | Usage error, or `source` refused to print secrets      |
| 2    | Config problem                                         |
| 3    | Not found (unknown env file or key, or `has` = false)  |
| 4    | Vault problem (missing key material, wrong passphrase) |
| 5    | IO or permission error                                 |

- No `openenv.json`: ask which project to use, or use `--root <dir>` / `--config <path>` when its
  location is known.
- Locked file or missing key material: ask the user to provide access to the configured key file or
  passphrase. Do not invent, reset, or guess key material.
- With the default `auto` key source, OpenEnv tries `OPENENV_PASSPHRASE` then the configured key
  file; non-interactive sessions cannot use a terminal prompt. Keep passphrases out of command
  arguments.
- A non-sensitive registered file can be migrated with `encrypt`. If it is already marked sensitive
  but reports `unencrypted`, stop for recovery: `encrypt` rejects already-sensitive entries, so
  retrying it will not repair that state. Preserve the files and do not overwrite the config.
- `materialized` means a plaintext copy exists alongside the encrypted source of truth; report the
  exposure without reading it or deleting it without authorization.
- `--json` structures successful command data, not errors; failures go to stderr. `exec` passes
  through child output and its exit code, which need not be one of the OpenEnv codes above.
- Use `openenv help <command>` to check command-specific options.

For programmatic use in Deno, see [OpenEnv SDK](../openenv-sdk/SKILL.md).
