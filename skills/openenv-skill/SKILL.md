---
name: openenv-skill
description: Use OpenEnv CLI to safely discover, read, write, and run programs with project environment variables. Use whenever a task needs values from an OpenEnv-managed env file.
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
5. Do not create or overwrite key material. Ask the user to provide or restore it when needed.

## Find and check variables

Run commands from the project directory; OpenEnv searches upward for `openenv.json`.

```sh
openenv list --json
openenv keys .env.production --json
openenv has .env.production API_TOKEN
```

`list` shows registered files, sensitivity, status, and key counts. Status can be `ok`, `empty`,
`missing`, `locked`, `unencrypted`, or `materialized`. Use the exact `filepath` reported by `list`;
if a default env file is configured, commands that accept a file can use it implicitly.
`keys` lists names only. `has` prints no value and exits `0` when a key exists or `3` when it does
not.

## Use values

Prefer running the target program with the env file:

```sh
openenv exec .env.production -- npm run deploy
openenv exec .env -- node scripts/check-db.js
```

OpenEnv passes the values in the child process environment, inherits its standard input/output, and
returns the child process exit code. Use `--no-inherit` when the child should receive only the env
file plus a minimal base environment. To check a value without displaying it:

```sh
openenv exec .env.production -- sh -c 'test -n "$API_TOKEN" && echo token-present'
```

## Add, change, or remove values

For secrets, get the value from the user or an approved secret source and pipe it through stdin:

```sh
printf '%s' "$NEW_TOKEN" | openenv set .env.production API_TOKEN --stdin
```

Never put a secret directly in the command. Positional values are appropriate only for non-secret
settings:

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
openenv encrypt .env.legacy
openenv remove .env.local
```

`init` creates the project config and local key file, and adds the key file to `.gitignore`.
`add --sensitive` encrypts existing contents and removes the plaintext copy. `remove` unregisters a
file but keeps it unless `--delete` is supplied. Do not materialize a plaintext file unless the user
specifically requests it; warn that it must not be committed.

## Exit codes and troubleshooting

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Usage error, or `source` refused to print secrets |
| 2 | Config problem |
| 3 | Not found (unknown env file or key, or `has` = false) |
| 4 | Vault problem (missing key material, wrong passphrase) |
| 5 | IO or permission error |

- No `openenv.json`: ask which project to use, or use `--root <dir>` / `--config <path>` when its
  location is known.
- Locked file or missing key material: ask the user to provide access to the configured key file or
  passphrase. Do not invent, reset, or guess key material.
- A sensitive file is still plaintext: run `openenv encrypt <file>` after confirming that is the
  intended migration.
- Use `openenv help <command>` to check command-specific options.

For programmatic use in Deno, see [OpenEnv SDK](../openenv-sdk/SKILL.md).
