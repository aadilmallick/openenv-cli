# 04 — Cross-platform correctness

The binary ships for macOS, Linux, and Windows on x86_64 and aarch64. Each of those is a different
filesystem, shell, terminal, and permission model. These are the failures that actually happen.

## Paths

- Use `node:path` (`join`, `resolve`, `dirname`, `basename`, `relative`, `isAbsolute`) for all path
  work. Never concatenate with `/`.
- Store configured paths as **forward-slash relative** strings, then resolve per platform.
- Reject `..` segments and absolute paths from config. After resolving, assert `relative(root, target)`
  does not start with `..` and is not absolute (case-insensitive check on Windows is not enough — use
  `relative`, then normalize).
- Windows drive paths (`C:\x`) are not caught by `isAbsolute` alone on POSIX; test explicitly:

```ts
if (isAbsolute(input) || /^[A-Za-z]:[\\/]/.test(input)) throw new ConfigError("must be relative");
```

- Do not assume a path is a file because `stat` succeeded — check `stat.isFile` and `isDirectory`.
- Long paths and trailing dots are legal on POSIX and problematic on Windows. Keep generated names
  short and never end a path segment with `.` or a space.

## Text and encoding

- Write with `\n`. Git normalizes on checkout if `.gitattributes` says so, but your parser should
  accept `\r\n` by stripping a trailing `\r` per line.
- Read and write UTF-8 explicitly. `Deno.readTextFile`/`writeTextFile` are UTF-8.
- When printing tables, do not assume a monospaced terminal handles wide glyphs (`•`, `◈`, emoji) at
  one column each. Pad with spaces and keep alignment best-effort; never crash on encoding.
- On Windows, legacy consoles may mangle non-ASCII. Offer `--no-color`, and prefer ASCII fallbacks for
  the mask character if `Deno.build.os === "windows"` and the value is not being piped.

## Environment

- `HOME` does not exist on Windows; use `USERPROFILE` as a fallback, or `Deno.env.get("HOME") ??
  Deno.env.get("USERPROFILE")`.
- `PATH` is `Path` on Windows in some contexts, but Deno exposes `PATH` uniformly. Use
  `Deno.env.get("PATH")` and split with `path.delimiter` (`;` on Windows, `:` elsewhere).
- `TMPDIR` vs `TEMP`/`TMP`: just use `Deno.makeTempDir()`, which handles all three.
- Case-insensitive environment variables on Windows: treat keys case-sensitively but warn on
  duplicates that differ only by case.

## Permissions

- There is no POSIX mode on Windows. Guard every `chmod`:

```ts
if (Deno.build.os !== "windows") await Deno.chmod(path, 0o600);
```

- Permission failures surface as `Deno.errors.PermissionDenied` or `Deno.errors.NotCapable`; map both
  to exit 5 with a message naming the path.
- When creating key material or tokens, write with `0o600` on POSIX and rely on the user profile ACL on
  Windows. Say so in the README instead of implying parity.

## Process execution

- Pass argv as an array. Never build a shell string: quoting differs, and values leak into `ps`.
- Use `new Deno.Command(program, { args, env, cwd, stdin, stdout, stderr })`.
- To forward stdio, use `"inherit"`; to capture, use `"piped"` and decode.
- Return the child's exit code (`(await child.spawn().status).code`), do not collapse it to 0/1.
- On Windows, `program` may need `.exe`, and scripts (`.cmd`, `.ps1`) need the interpreter
  (`cmd /c`, `powershell -File`). Resolve with `Deno.build.os === "windows"` branches.
- Signals: `SIGTERM`/`SIGINT` handling via `Deno.addSignalListener` is POSIX-first; on Windows only
  `SIGINT` is reliable. Always leave a `try/finally` cleanup path that does not depend on signals.
- A child that inherits stdin competes with your own prompts. Make prompting explicit
  (`--stdin`, TTY detection) rather than implicit.

## Stdin

- Detect interactive input with `Deno.stdin.isTerminal()`. In CI and tests it is false.
- Reading a value: read all of stdin, then strip **one** trailing newline. Do not trim spaces inside
  the value; secrets can contain them (rare) and trailing whitespace is still a bug to preserve.
- Hidden passphrase prompts require raw mode, which is TTY-only. Guard with `isTerminal()` and fall
  back to an env var or key file; never hang a CI job waiting for a prompt.

## Compile targets

```bash
deno compile --allow-read --allow-write --allow-env --allow-run --allow-sys \
  --target x86_64-unknown-linux-gnu   --output mycli-linux-x86_64   main.ts
deno compile ... --target aarch64-unknown-linux-gnu  --output mycli-linux-aarch64
deno compile ... --target x86_64-apple-darwin        --output mycli-macos-x86_64
deno compile ... --target aarch64-apple-darwin       --output mycli-macos-aarch64
deno compile ... --target x86_64-pc-windows-msvc     --output mycli-windows-x86_64.exe main.ts
deno compile ... --target aarch64-pc-windows-msvc    --output mycli-windows-aarch64.exe main.ts
```

Naming convention: `<name>-<os>-<arch>` with `.exe` only for Windows. Keep it identical in the
workflow, the installers, the formula, and `SHA256SUMS`; a one-character mismatch breaks installs.

Notes:

- `deno compile` embeds the runtime; the result needs no Deno install. It does **not** embed your
  code's dynamic imports unless they are statically reachable — check any plugin loading.
- macOS binaries are unsigned. Gatekeeper may require `xattr -d com.apple.quarantine` for downloads
  via a browser (curl-installed files are fine). Document it; do not claim notarization.
- Windows ARM64 builds run on ARM devices; x86_64 builds run under emulation on ARM. Offer both.
- Only the runner's native target can be smoke-tested in that job. Everything else is verified by
  checksum and by a real install on the target OS.

## Shell snippets you ship

- POSIX installer: `/bin/sh`, `set -eu`, no bashisms, quote every variable, use `mktemp -d` and a
  `trap` cleanup.
- PowerShell installer: `$ErrorActionPreference = 'Stop'`, `Invoke-WebRequest`, `Get-FileHash
  -Algorithm SHA256`, expand to `$env:LOCALAPPDATA\<name>\bin`, and print a PATH instruction rather
  than editing the registry silently.
- Never `curl ... | sudo sh`. Install to a user directory by default.
