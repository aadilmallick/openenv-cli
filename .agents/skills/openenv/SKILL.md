---
name: openenv
description: Read, write, and use environment variables from openenv-managed .env files without printing or editing the files directly. Use whenever a task needs an API key, token, database URL, or any env var, or when asked to add, update, list, or remove one.
---

# openenv

`openenv` manages the `.env` files registered in `openenv.json`. Files marked sensitive are
encrypted at rest, and every value from them is masked in output unless `--reveal` is passed. Your
job is to move values between the vault and the programs that need them without ever putting a
secret in your context window.

## Golden rules

1. **Never read env files directly.** No `cat .env*`, no file reads on `.env`, `.env.*`,
   `openenv.json`, or `*.enc`. What you see may be a secret or a misleading stale copy.
2. **Never pass `--reveal`.** It prints the real value. If a human explicitly asks to see a secret,
   ask them to run the command themselves.
3. **Never pass a secret as an argument.** Arguments leak into shell history, process listings, and
   logs. Pipe values on stdin instead.
4. **Never edit env files or `openenv.json` by hand.** Use the commands below.
5. **Use `exec` to consume a secret.** openenv injects it into the child process environment and
   prints nothing.

## Step 1: see what is registered

```bash
openenv list --json
```

Each entry has `filepath`, `sensitive`, `status`, and `keys`. `status` is one of `ok`, `empty`,
`missing`, `locked` (no key material available), `unencrypted` (a sensitive file still on disk as
plaintext), or `materialized` (a plaintext copy exists next to a valid envelope).

Do not pass a `file` when `openenv.json` has a `defaultEnvFile`; commands fall back to it. Otherwise
use the exact `filepath` shown by `list`.

## Step 2: check for a variable without revealing it

```bash
openenv has .env.production STRIPE_KEY     # exit 0 = present, exit 3 = absent
openenv keys .env.production --json        # names only, never values
```

`keys` and `has` are safe to run any time. They never print values.

## Step 3: use the value

Run the program with the env file loaded. This is always preferred over reading the value yourself.

```bash
openenv exec .env.production -- npm run deploy
openenv exec .env -- node scripts/check-db.js
openenv exec .env --no-inherit -- printenv APP_ENV
```

The child process sees the variables as normal environment variables. openenv passes its own
stdin/stdout/stderr through and exits with the child's exit code.

Inside a shell command you can assert a variable exists without printing it:

```bash
openenv exec .env.production -- sh -c 'test -n "$DATABASE_URL" && echo database-url-present'
```

## Step 4: add or update a value

Read the current value first if you need to change only part of it — but do that **inside** a
process, never by printing it:

```bash
# Ask the human for the value, then pipe it in. Never inline it as an argument.
printf '%s' "$NEW_TOKEN" | openenv set .env.production API_TOKEN --stdin
```

- `openenv set <file> <key> [value]` — the positional form is fine for non-secrets such as URLs,
  ports, and feature flags.
- `--stdin` reads the value from stdin and strips one trailing newline.
- Updating an existing key overwrites it; the command reports `Updated` or `Added` and never echoes
  the value.
- Values with spaces, `#`, or newlines are quoted automatically.

Remove a key:

```bash
openenv unset .env.production OLD_TOKEN
```

## Step 5: run a one-off shell with the variables loaded

For non-sensitive files only:

```bash
eval "$(openenv source .env)"
```

`openenv source` refuses to print values from a sensitive file without `--reveal` — that is
expected. Use `exec` instead of overriding it.

Machine formats, when you need to transform a non-sensitive config:

```bash
openenv source .env --format dotenv
openenv source .env --format json --prefix APP_
```

## Working with a new env file

```bash
openenv init                                  # first time only; creates openenv.json
openenv add .env.local                        # plaintext file
openenv add .env.production --sensitive       # encrypted; existing contents migrate
openenv add .env.staging --sensitive --tag staging --required-key API_URL
openenv remove .env.staging                   # unregister, keep files
openenv remove .env.staging --delete          # unregister and delete files
openenv encrypt .env.legacy                   # migrate a plaintext file in place
```

`add --sensitive` encrypts existing plaintext contents and removes the plaintext copy. Then set
values with `set`; do not re-create the plaintext file.

`openenv materialize <file> --reveal` writes a plaintext copy for tools that need a real `.env` on
disk. Only do this when the user asks for it, and warn that the plaintext copy must not be
committed.

## If your client speaks MCP

When the environment offers an MCP server, prefer it to shelling out: `openenv mcp` exposes
`list_env_files`, `keys`, `has`, `get_masked`, `set`, `unset`, and `exec` with exactly the same rules.
No tool returns an unmasked value, so `get_masked` is the only read you should ever call; use `exec`
when a program needs the real thing.

## Exit codes

| Code | Meaning                                                                     |
| ---- | --------------------------------------------------------------------------- |
| 0    | Success                                                                     |
| 1    | Usage error, or `source` refused to print secrets                           |
| 2    | Config problem (missing/invalid `openenv.json`, unencrypted sensitive file) |
| 3    | Not found (unknown env file or key); also `has` when the key is absent      |
| 4    | Vault problem (missing key material, wrong passphrase)                      |
| 5    | IO or permission error                                                      |

## Troubleshooting

- **`No key material available` (exit 4):** the user must set `OPENENV_PASSPHRASE`, restore the key
  file named in `openenv.json` (`secrets.keyFile`), or run `openenv init` / `openenv encrypt`
  themselves. Tell them; do not invent a key.
- **`registered as sensitive but exists as plaintext` (exit 2):** run `openenv encrypt <file>`; it
  is idempotent in intent and removes the plaintext copy.
- **`Could not decrypt` (exit 4):** the passphrase or key file does not match. Ask the user to fix
  key material; never try to brute-force or rewrite the envelope.
- **`locked` in `list`:** values exist but cannot be read in this environment. Use `exec` from an
  environment that has the key, or ask the user to unlock it.
- **No `openenv.json` (exit 2):** confirm with the user where the project root is, or pass
  `--root <dir>` / `--config <path>`.

## SDK (when the task is code, not a command)

```ts
import { OpenEnv } from "openenv";

const env = await OpenEnv.load();
await env.apply(); // decrypt + Deno.env.set for the default file
const token = await env.get(".env", "API_TOKEN"); // real value, for requests
console.log(await env.getMasked(".env", "API_TOKEN")); // safe to log
await env.exec(".env", "npm", ["run", "deploy"]); // never prints secrets
```

`get()` returns the real value, so never log it. `getMasked()`, `allMasked()`, `toJSON()`, and
`console.log(env)` are safe. Use `env.exec()` to hand secrets to a subprocess instead of building
command lines yourself.
