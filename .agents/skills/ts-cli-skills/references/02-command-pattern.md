# 02 — The OOP command pattern

## The shape

One command = one class. The class declares its own metadata and implements exactly one behavior.

```ts
export interface CommandContext {
  app: App;                 // domain state, already discovered
  args: Args;               // parsed flags + positionals
  json: boolean;
  quiet: boolean;
  color: boolean;
  cwd: string;
  interactive: boolean;     // false in tests and CI
  stdout(text: string): void;
  stderr(text: string): void;
}

export interface CommandOutput {
  text?: string;            // human output, ignored when --json and data is set
  data?: unknown;           // machine output for --json
  exitCode?: number;        // default 0
}

export abstract class Command {
  abstract readonly name: string;
  abstract readonly summary: string;
  readonly usage: string = "";
  readonly details: string = "";
  readonly examples: string[] = [];
  readonly options: OptionSpec[] = [];
  readonly aliases: string[] = [];
  readonly requiresConfig: boolean = true;
  abstract execute(ctx: CommandContext): Promise<CommandOutput>;
}
```

A concrete command:

```ts
export class GetCommand extends Command {
  readonly name = "get";
  readonly summary = "Print one value";
  override readonly usage = "mycli get [options] <key>";
  override readonly examples = ["mycli get API_URL", "mycli get API_URL --json"];
  override readonly options: OptionSpec[] = [
    { name: "reveal", type: "boolean", description: "Print a masked value in full" },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const key = ctx.args.requirePositional(0, "key");
    const value = await ctx.app.get(key);
    if (value === undefined) {
      throw new NotFoundError(`Key "${key}" is not set.`, "Run `mycli list`.");
    }
    return { text: value, data: { key, value } };
  }
}
```

## Why not a switch

| Switch-based CLI                   | Command objects                                  |
| ---------------------------------- | ------------------------------------------------ |
| Business logic mixed with argv     | `execute(ctx)` is callable from any transport     |
| Adding a command edits dispatch    | Add a class + one registry line                  |
| Help drifts from behavior          | Help renders from the same metadata              |
| Tests must spawn a process         | Tests call `execute()` or `runCli()` in-process  |
| MCP/HTTP needs duplicated logic    | Reuse the same objects with a different context  |

The last row is the payoff: a `mcp` command can build a context and call `execute()` directly, so the
agent surface never diverges from the CLI.

## Dispatch

`runCli(argv, io)` does five things and nothing else:

1. Locate the command name, skipping global flags that consume a value (`--root`, `--config`, ...).
2. Parse the remaining argv against `[...command.options, ...globalOptions]`.
3. Handle `--version`, `--help`, `help <command>`, and unknown commands before touching the project.
4. Build the project/app (unless the command opts out, like `init`).
5. Execute, then render: `data` as JSON when `--json`, else `text` verbatim.

Argument parsing rules that prevent surprises:

- `--flag=value` and `--flag value` both work.
- `--no-flag` negates booleans only.
- Unknown flags are a usage error (exit 1), never silently ignored.
- `--` stops parsing; everything after it is `ctx.args.rest` (for `exec`-style passthrough).
- Short flags may be combined with their value (`-r./dir`).

Do not let a command read `Deno.args`, call `Deno.exit`, or write to stdout. Those three shortcuts
are exactly what make a CLI untestable and unportable.

## Global flags

Implement once, document once, test once:

| Flag                    | Purpose                                          |
| ----------------------- | ------------------------------------------------ |
| `--json`                | machine-readable output on every data command    |
| `--quiet` / `-q`        | drop informational notes (never drop errors)     |
| `--color` / `--no-color`| ANSI control; also honor `NO_COLOR`, `FORCE_COLOR` |
| `--root <dir>`          | explicit project root                            |
| `--config <path>`       | explicit config file                             |
| `--help` / `-h`         | command help, no project needed                  |
| `--version` / `-v`      | version, no project needed                       |

`--json` must produce output that a program can parse with no scraping: stable keys, no ANSI, no
notes on stdout. Send notes to stderr.

## Errors and exit codes

Define the table once in `errors.ts` and never invent codes in commands:

| Code | Meaning                             | Typical cause                          |
| ---- | ----------------------------------- | -------------------------------------- |
| 0    | success                             |                                        |
| 1    | usage                               | bad flag, missing argument, refused op |
| 2    | config                              | missing/invalid config, unsafe state   |
| 3    | not found                           | unknown key, file, or record           |
| 4    | state/vault                         | locked, wrong passphrase               |
| 5    | IO / permission                     | unwritable path, denied permission     |

```ts
export class CliError extends Error {
  constructor(message: string, readonly exitCode: ExitCodeValue = ExitCode.Usage, readonly hint?: string) {
    super(message);
    this.name = new.target.name;
  }
}
```

The top-level renderer prints `mycli: <message>` plus an optional `hint:` line to stderr and returns
`error.exitCode`. Unexpected exceptions become exit 5 with a stack — visible in bug reports, absent
from normal output.

A command that "succeeds with nothing to do" (removing an already-absent key) should exit 0 and say
so. Idempotency beats a nonzero status for a no-op.

## Help

Generate it. Never hand-maintain a usage string that can disagree with the parser.

- Root help: version, one-line purpose, command table aligned by name, global options, one safety
  note.
- Command help: summary, details, usage, aliases, examples, options (command + global).
- `help <unknown>` exits 1 and prints root help.
- No config or project is required to print help or version. Test this from an empty temp dir.

## Adding a command (checklist)

- [ ] Class in `src/commands/<name>.ts` with name, summary, usage, examples, options
- [ ] Registered in `src/commands/mod.ts`
- [ ] Throws typed errors, never calls `Deno.exit`
- [ ] Returns `{ text, data }` with a stable `data` shape
- [ ] `--json` covered by a test
- [ ] Success and every failure exit code covered by a test
- [ ] README command table and `--help` snapshot updated
