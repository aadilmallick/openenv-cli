# 01 — Scaffold the project

## Create the repo

```bash
mkdir mycli && cd mycli
git init -b main
deno init                      # only if you want Deno's own starter files
```

Prefer the suite scaffolder, which lays down the full structure and a passing test:

```bash
deno run -A <skill>/scripts/new-cli.ts --name mycli --repo owner/mycli \
  --tagline "Does one thing well" --dest .
```

Then `git add -A && git commit -m "feat: scaffold mycli"`.

## Layout

```
main.ts                    entrypoint: Deno.exit(await runCli(Deno.args))
deno.json                  version, exports, tasks, fmt/lint
src/
  cli.ts                   argv → command → context → output; help; errors
  command.ts               abstract Command + CommandContext + CommandOutput
  args.ts                  parser returning Args (no third-party dep)
  errors.ts                CliError subclasses + ExitCode table
  version.ts               VERSION constant (must match deno.json)
  style.ts                 ANSI wrapper, NO_COLOR / FORCE_COLOR / TTY aware
  util.ts                  pathExists, atomic write, table padding, base64
  app.ts                   config discovery + domain store (replace with yours)
  commands/
    mod.ts                 registry: `export const commands: Command[] = [...]`
    init.ts list.ts get.ts set.ts unset.ts
  sdk.ts                   optional programmatic surface, exported from deno.json
tests/
  helpers.ts               makeRunner, withProject, mustRun
  cli_test.ts              in-process + spawned coverage
scripts/
  generate_homebrew_formula.sh
.github/workflows/release.yml
install.sh  install.ps1
site/index.html            landing page (phase 4)
video/                     Remotion composition (phase 5)
```

## deno.json

```json
{
  "name": "mycli",
  "version": "0.1.0",
  "exports": { ".": "./src/sdk.ts" },
  "tasks": {
    "dev": "deno run -A main.ts",
    "test": "deno test -A",
    "check": "deno check main.ts src/sdk.ts",
    "lint": "deno lint",
    "fmt": "deno fmt",
    "compile": "deno compile --allow-read --allow-write --allow-env --allow-run --allow-sys --output dist/mycli main.ts"
  },
  "imports": { "@std/assert": "jsr:@std/assert@1" },
  "exclude": [".agents", "dist", "node_modules", "site", "video"],
  "fmt": { "lineWidth": 100, "semiColons": true, "singleQuote": false }
}
```

Why each piece:

- `exports` makes the CLI importable as a JSR package without a second build.
- `exclude` keeps `deno fmt`/`deno lint` out of vendored skills, compiled output, the Tailwind page,
  and the Remotion project. Deno 2 formats HTML; without this, `deno fmt --check` fails on the site.
- Explicit `--allow-*` in `compile` means the shipped binary has exactly the permissions it needs.

No runtime dependencies. `node:path` and `node:url` are built into Deno and stable; a third-party
arg parser or table library is a supply-chain cost you do not need for a CLI of this size.

## First files

`main.ts` is three lines and does nothing else:

```ts
import { runCli } from "./src/cli.ts";
Deno.exit(await runCli(Deno.args));
```

`src/version.ts` is the version the CLI prints. Add a test that reads `deno.json` and asserts
equality, because a binary that reports the wrong version is worse than one that reports none.

## Config discovery

If the tool has project-scoped state, discover it by walking up from `cwd`:

```ts
async function findUp(start: string, filename: string): Promise<string | undefined> {
  let current = resolve(start);
  while (true) {
    try {
      if ((await Deno.stat(join(current, filename))).isFile) return join(current, filename);
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}
```

Rules that keep this predictable:

- Every path stored in config is **relative** to the config file's directory.
- Reject absolute paths, Windows drive paths (`C:\`), and any segment equal to `..`.
- After resolving, verify the target is still under the root (`relative()` must not start with `..`).
- Commands accept `--root <dir>` and `--config <path>` to override discovery.
- Print the resolved root in `--json` output; debugging path bugs without it is guesswork.

## .gitignore

```
dist/
.openenv.key        # or whatever local key material the tool holds
.netlify
video/out/
video/build/
node_modules/
```

Never ignore `deno.lock`; commit it for reproducible CI.

## First green gate

```bash
deno fmt
deno lint
deno task check
deno task test
```

Commit only when all four pass. From here, every phase gate repeats this set, and CI repeats it on
every push.
