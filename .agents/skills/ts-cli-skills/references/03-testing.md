# 03 — Testing a CLI properly

## Three levels, all cheap

| Level            | What it exercises                        | How                                            | Speed   |
| ---------------- | ---------------------------------------- | ---------------------------------------------- | ------- |
| Unit             | pure functions, parser, formatting       | direct imports, `@std/assert`                  | ms      |
| Command (in-proc) | dispatch, flags, exit codes, filesystem  | `runCli(argv, { cwd, stdout, stderr })`        | ms      |
| End-to-end       | real argv, real stdin/stdout, child proc | `new Deno.Command(Deno.execPath(), {args:[...MAIN]})` | 10s of ms |
| Release smoke    | the compiled artifact                    | `./dist/mycli --version` in CI, one platform    | 1s      |

Most tests should be level 2. Level 3 exists for the things only a process boundary can prove:
stdin piping, child exit codes, signal handling, and that `main.ts` wires up correctly.

## Helpers

```ts
export type Runner = (...argv: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;

export function makeRunner(cwd: string): Runner {
  return async (...argv) => {
    let stdout = "";
    let stderr = "";
    const code = await runCli(argv, {
      cwd,
      stdout: (text) => (stdout += text),
      stderr: (text) => (stderr += text),
      interactive: false,
    });
    return { code, stdout, stderr };
  };
}

export async function withProject(fn: (dir: string, run: Runner) => Promise<void>, options = {}) {
  const dir = await Deno.makeTempDir({ prefix: "mycli-test-" });
  try {
    const run = makeRunner(dir);
    if (options.init !== false) {
      const result = await run("init", ...(options.initArgs ?? []));
      if (result.code !== 0) throw new Error(`init failed: ${result.stderr}`);
    }
    await fn(dir, run);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

export async function mustRun(run: Runner, ...argv: string[]) {
  const result = await run(...argv);
  if (result.code !== 0) throw new Error(`${argv.join(" ")} failed (${result.code}): ${result.stderr}`);
  return result;
}
```

`withProject` always cleans up in `finally`, even when an assertion throws. Without that, a failing
run leaves temp dirs behind and eventually fills the disk in CI.

## What to cover before the first tag

**Behavior**

- [ ] `--help` and `--version` from an empty temp dir (no project required)
- [ ] happy path for every command, asserting both `stdout` and the resulting files
- [ ] `--json` shape for every data command, parsed with `JSON.parse`
- [ ] default-value fallbacks (no explicit target uses the configured default)
- [ ] idempotent operations (remove twice, init twice)
- [ ] discovery from a nested working directory
- [ ] alias resolution

**Failure**

- [ ] unknown command → 1, unknown option → 1, missing positional → 1
- [ ] missing config → 2 with the file path in the message
- [ ] unknown record/key → 3
- [ ] invalid state (e.g. wrong key material) → 4
- [ ] unwritable path / permission → 5 where the platform allows simulating it

**Process**

- [ ] values read from stdin are written and never echoed
- [ ] passthrough command returns the child's exit code (assert `7`, not just `!= 0`)
- [ ] stdout stays clean when `--json` is set (stderr may carry notes)

Assert exact exit codes. A test that only checks "nonzero" will pass forever while your documented
contract rots.

## Test hygiene

- **No network.** Tests must pass on a plane. Mock at the fetch boundary if the tool has one.
- **No ambient env.** Clear `HOME`-derived behavior by passing explicit `--root`; set and restore any
  env var a test touches (`Deno.env.delete` in `finally`).
- **No shared temp paths.** `Deno.makeTempDir` per test, unique prefix.
- **No clock dependence.** Inject `now()` or accept a timestamp parameter; never assert on "today".
- **No unicode assumptions in assertions** on Windows terminals; compare strings, not rendered tables.
- **Keep snapshots narrow.** Snapshot command help for one command, not the entire root help, or every
  new command rewrites the snapshot.

## CI

```yaml
- run: deno fmt --check
- run: deno lint
- run: deno task check
- run: deno test -A
```

Then compile on the runner's own platform and smoke test only that artifact:

```yaml
- run: deno compile --allow-read --allow-write --allow-env --allow-run --allow-sys -o dist/mycli main.ts
- run: ./dist/mycli --version
```

Cross-compiled binaries for other platforms cannot be executed on the Linux runner. Verify those by
checksum on a real machine or in a follow-up install test, and say which is which in the release
notes. Do not claim a binary works because it compiled.

## Performance and permissions

- A CLI should start in well under 100 ms. Avoid top-level awaits that read the network or scan the
  filesystem at import time.
- Deno tests need `-A` because tests touch temp dirs and spawn processes; the shipped binary should
  still use the narrowest `--allow-*` set.
- If a test needs a permission the binary does not, that is a smell: the test is exercising something
  the product cannot do.
