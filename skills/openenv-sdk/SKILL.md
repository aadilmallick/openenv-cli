---
name: openenv-sdk
description: Use the OpenEnv TypeScript SDK from Deno code to inspect, update, and apply registered environment files or run a child process with their values. Use when integrating OpenEnv programmatically.
---

# OpenEnv SDK

The SDK provides programmatic access to environment files registered in `openenv.json`. Use it in
Deno projects and keep real values out of logs, command arguments, and agent output.

## Load the project

```ts
import { OpenEnv } from "openenv";

const env = await OpenEnv.load(); // finds openenv.json upward from the working directory
```

`OpenEnv.load()` is non-interactive by default. It throws a configuration or vault error if the
project cannot be loaded or required key material is unavailable; do not catch these errors by
printing sensitive values or creating replacement keys. Pass options when the project is not in the
current directory:

```ts
const env = await OpenEnv.load({ cwd: "/path/to/project" });
// Alternatives include { root: "project-dir" } or { configPath: "path/to/openenv.json" }.
```

The SDK uses Deno filesystem and environment APIs. Grant only the permissions the application
needs; reading configuration requires read access, writes require write access, `apply()` needs
environment access, and `exec()` needs process execution access.

## Inspect and check without exposing values

```ts
const files = env.files();              // registered config entries
const status = await env.inspect();     // entries with status and key counts
const names = await env.keys(".env");   // variable names only
const present = await env.has(".env", "API_TOKEN");
const preview = await env.getMasked(".env", "API_TOKEN");
const safeValues = await env.allMasked(".env");
console.log(env);                       // metadata only
```

Use a registered filepath or omit it to use the configured default env file. `inspect()` reports
metadata such as `ok`, `empty`, `missing`, `locked`, or `unencrypted`; it does not return the
environment values.

## Consume values

`get()` and `all()` return real values. Use them only when application logic needs the value, and
never log, serialize, or include their results in error messages or command arguments:

```ts
const token = await env.get(".env.production", "API_TOKEN");
if (token === undefined) throw new Error("API_TOKEN is not configured");
await callService({ token });
```

Use `getMasked()` or `allMasked()` for diagnostics. To provide values to another program, prefer
`exec()` so values are passed through its environment instead of being printed:

```ts
const code = await env.exec(".env.production", "npm", ["run", "deploy"]);
```

`exec(reference, program, args, options)` inherits the current environment by default, then overlays
the selected env file. Set `{ cleanEnv: true }` to pass only a minimal base environment plus the
file values. Standard input, output, and error are inherited; the method returns the child's exit
code.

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
arguments.

## Safe summaries and errors

`toJSON()`, `console.log(env)`, `getMasked()`, and `allMasked()` are suitable for summaries and
diagnostics. `get()`, `all()`, `Deno.env`, and values passed into application code are not safe to
log. If loading fails because a key file or passphrase is unavailable, ask the user to provide the
configured key material; never invent, replace, or guess it.

For shell-driven usage and CLI troubleshooting, see [OpenEnv CLI](../openenv-skill/SKILL.md).
