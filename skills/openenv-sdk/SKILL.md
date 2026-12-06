---
name: openenv-sdk
description: Integrate the OpenEnv TypeScript SDK into Deno applications to inspect, read, update, and apply registered environment files or run child processes with their values. Use when writing or debugging programmatic OpenEnv usage, including imports, default-file selection, permissions, masking, apply options, or SDK errors; use the CLI skill for shell-only tasks.
---

# OpenEnv SDK

The SDK provides programmatic access to environment files registered in `openenv.json`. Use it in
Deno projects and keep real values out of logs, command arguments, and agent output.

## Load the project

```ts path=null start=null
import { OpenEnv } from "openenv";

const env = await OpenEnv.load(); // finds openenv.json upward from the working directory
```

The implementation is Deno-specific (`Deno.env`, `Deno.Command`, filesystem APIs); do not assume
Node.js or browser support. The bare `"openenv"` import above is documented shorthand, not proof of
an npm or JSR package. In this repository import `./src/sdk.ts` from a root-level script. In another
Deno project, vendor the source and map `"openenv"` to its `src/sdk.ts` in `deno.json`; preserve its
relative dependencies. Do not invent a package registry URL.

`OpenEnv.load()` discovers and validates configuration without decrypting every env file. It is
non-interactive by default. Missing key material generally fails later, when an operation accesses
encrypted contents, rather than during loading. Pass options to select a project explicitly:

```ts
const env = await OpenEnv.load({ cwd: "/path/to/project" });
// Alternatives include { root: "project-dir" } or { configPath: "path/to/openenv.json" }.
```

The SDK uses Deno filesystem and environment APIs. Grant only the permissions the application needs;
reading configuration requires read access, writes require write access, `apply()` needs environment
access, and `exec()` needs process execution access. Vault lookup also needs environment access for
`OPENENV_PASSPHRASE` and read access to the key file when applicable. For a repository-local script
that only reads/applies configuration, start with `deno run --allow-read --allow-env script.ts`; add
`--allow-write` for updates and `--allow-run` for subprocesses. Narrow permission scopes for the
deployment rather than granting `-A` by default.

## Inspect and check without exposing values

```ts
const files = env.files(); // registered config entries
const status = await env.inspect(); // entries with status and key counts
const names = await env.keys(".env"); // variable names only
const present = await env.has(".env", "API_TOKEN");
const preview = await env.getMasked(".env.production", "API_TOKEN");
const maskedValues = await env.allMasked(".env.production");
console.log(env); // metadata only
```

Use a registered filepath, relative to the project config directory. `keys`, `all`, `allMasked`, and
`apply` can omit the reference to use `defaultEnvFile`. For methods with required arguments after
the reference, pass `undefined` explicitly: `env.has(undefined, "API_TOKEN")`,
`env.get(undefined, "API_TOKEN")`, or `env.set(undefined, "FEATURE_FLAG", "on")`. `getMasked` and
`unset` follow the same convention, as does `exec`.

`inspect()` reports metadata such as `ok`, `empty`, `missing`, `locked`, `unencrypted`, or
`materialized`; it does not return values. It may report `locked` rather than throw for failed
decryption. `getMasked()` and `allMasked()` mask only sensitive files and return real values for
non-sensitive ones. Prefer names/counts for diagnostics when sensitivity is uncertain.

## Consume values

`get()` and `all()` return real values. Use them only when application logic needs the value, and
never log, serialize, or include their results in error messages or command arguments:

```ts
const token = await env.get(".env.production", "API_TOKEN");
if (token === undefined) throw new Error("API_TOKEN is not configured");
// Pass token to the application's client in memory, never to logs or command arguments.
```

Use masked reads for diagnostics only after verifying sensitivity. To provide values to another
program, prefer `exec()` so values are passed through its environment instead of being printed:

```ts
const code = await env.exec(".env.production", "npm", ["run", "deploy"]);
```

`exec(reference, program, args, options)` inherits the current environment by default, then overlays
the selected env file. Options include `cwd` and `cleanEnv`. `{ cleanEnv: true }` selects a minimal
base in OpenEnv, but the current `Deno.Command` call does not set `clearEnv`; do not treat this
option as a guarantee of environment isolation. Standard input, output, and error are inherited; the
method returns the child's exit code. Check the code explicitly; a nonzero child exit does not
throw. The child can still leak secrets through logs, so avoid environment dumps and tracing.

## Apply to the current process

Use `apply()` only when code in the current process needs normal `Deno.env` access:

```ts
const appliedNames = await env.apply(); // configured default file
await env.apply(".env", { only: ["API_URL"], prefix: "APP_", override: false });
```

It returns the variable names applied. By default existing process values are overridden; set
`override: false` to preserve them. `only` filters keys and `prefix` changes the destination names.
Do not print `Deno.env` or expose values while diagnosing a failure.

## Update values

```ts
await env.set(".env", "FEATURE_FLAG", "on");
const removed = await env.unset(".env", "OLD_SETTING");
```

Use SDK writes when the program intentionally manages configuration. For interactive or agent-driven
secret entry, prefer the CLI's `set --stdin` workflow so the secret is not embedded in source or
arguments. `set()` returns `Promise<void>` and overwrites an existing value. `unset()` returns
`true` only when a key was removed. `has()` tests existence, not whether a value is nonempty;
`get()` returns `undefined` for an absent key. These methods operate on registered files only: use
the CLI to initialize, register, or encrypt files; do not invent `env.init()`, `env.add()`, or
`env.encrypt()` methods.

## Safe summaries and errors

`toJSON()`, `JSON.stringify(env)`, and Deno's `console.log(env)` expose metadata rather than env
values. Masked reads are conditional on file sensitivity, not universally safe to log. `get()`,
`all()`, `Deno.env`, passphrases, and application client inputs are not safe to log.

SDK operations reject with errors rather than returning CLI exit codes. Missing/invalid
configuration causes a `ConfigError`; unknown registered files cause `NotFoundError`; missing or
incorrect key material causes `VaultError` when encrypted data is accessed. Permission failures may
be native Deno errors. Do not assume these error classes are re-exported from the SDK entrypoint.
Report only safe context (operation and key name), not values or environment dumps.

Have the owner restore original key material for an existing vault. Never invent, replace, or guess
it, enable interactive prompts in an unattended process, or read/edit managed env files directly.
`loadOpenEnv(options)` is an exported convenience wrapper for `OpenEnv.load(options)`.

For shell-driven usage and CLI troubleshooting, see [OpenEnv CLI](../openenv-skill/SKILL.md).
