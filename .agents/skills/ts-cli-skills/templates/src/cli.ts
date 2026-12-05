import { type OptionSpec, parseArgs } from "./args.ts";
import { Store, type StoreOptions } from "./app.ts";
import { commands, findCommand } from "./commands/mod.ts";
import type { Command, CommandContext } from "./command.ts";
import { CliError, ExitCode } from "./errors.ts";
import { createStyle, shouldUseColor, type Style } from "./style.ts";
import { padColumn } from "./util.ts";
import { VERSION } from "./version.ts";

export interface CliIO {
  cwd?: string;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
  interactive?: boolean;
}

const encoder = new TextEncoder();

function globalOptions(): OptionSpec[] {
  return [
    {
      name: "json",
      type: "boolean",
      description: "Machine-readable JSON output",
    },
    {
      name: "quiet",
      alias: "q",
      type: "boolean",
      description: "Suppress informational notes",
    },
    {
      name: "color",
      type: "boolean",
      default: shouldUseColor(undefined),
      description: "Use ANSI colors (--no-color to disable)",
    },
    {
      name: "root",
      type: "string",
      description: "Project root",
      placeholder: "<dir>",
    },
    {
      name: "config",
      type: "string",
      description: "Path to the config file",
      placeholder: "<path>",
    },
    { name: "help", alias: "h", type: "boolean", description: "Show help" },
    {
      name: "version",
      alias: "v",
      type: "boolean",
      description: "Print the version",
    },
  ];
}

/** argv → command → context → output. The only place that knows about process IO. */
export async function runCli(argv: string[], io: CliIO = {}): Promise<number> {
  const writeOut = io.stdout ??
    ((text: string) => {
      Deno.stdout.writeSync(encoder.encode(text));
    });
  const writeErr = io.stderr ??
    ((text: string) => {
      Deno.stderr.writeSync(encoder.encode(text));
    });
  let style = createStyle(shouldUseColor(undefined));

  try {
    const cwd = io.cwd ?? Deno.cwd();
    const specs = globalOptions();
    const located = locateCommand(argv, specs);

    if (!located) {
      const parsed = parseArgs(argv, specs);
      style = createStyle(parsed.boolean("color"));
      if (parsed.boolean("version")) {
        writeOut(`{{name}} ${VERSION}\n`);
        return ExitCode.Ok;
      }
      writeOut(helpText(style));
      return ExitCode.Ok;
    }

    if (located.name === "help") {
      const parsed = parseArgs(withoutIndex(argv, located.index), specs);
      style = createStyle(parsed.boolean("color"));
      const targetName = parsed.positionals[0];
      if (targetName) {
        const target = findCommand(targetName);
        if (!target) {
          writeErr(
            `${style.red("{{name}}:")} unknown command "${targetName}"\n`,
          );
          writeOut(helpText(style));
          return ExitCode.Usage;
        }
        writeOut(helpText(style, target));
        return ExitCode.Ok;
      }
      writeOut(helpText(style));
      return ExitCode.Ok;
    }

    const command = findCommand(located.name);
    if (!command) {
      writeErr(`${style.red("{{name}}:")} unknown command "${located.name}"\n`);
      writeOut(helpText(style));
      return ExitCode.Usage;
    }

    const parsed = parseArgs(withoutIndex(argv, located.index), [
      ...command.options,
      ...specs,
    ]);
    style = createStyle(parsed.boolean("color"));
    if (parsed.boolean("version")) {
      writeOut(`{{name}} ${VERSION}\n`);
      return ExitCode.Ok;
    }
    if (parsed.boolean("help")) {
      writeOut(helpText(style, command));
      return ExitCode.Ok;
    }

    const storeOptions: StoreOptions = {
      cwd,
      root: parsed.string("root"),
      configPath: parsed.string("config"),
    };
    const store = command.requiresConfig
      ? await Store.discover(storeOptions)
      : Store.forInit(storeOptions);

    const ctx: CommandContext = {
      store,
      args: parsed,
      json: parsed.boolean("json"),
      quiet: parsed.boolean("quiet"),
      color: parsed.boolean("color"),
      cwd,
      interactive: io.interactive ?? true,
      stdout: writeOut,
      stderr: writeErr,
    };

    const output = await command.execute(ctx);
    if (ctx.json && output.data !== undefined) {
      writeOut(JSON.stringify(output.data, null, 2) + "\n");
    } else if (output.text !== undefined && output.text !== "") {
      writeOut(output.text.endsWith("\n") ? output.text : output.text + "\n");
    }
    return output.exitCode ?? ExitCode.Ok;
  } catch (error) {
    return reportError(error, writeErr, style);
  }
}

function reportError(
  error: unknown,
  writeErr: (text: string) => void,
  style: Style,
): number {
  if (error instanceof CliError) {
    writeErr(`${style.red("{{name}}:")} ${error.message}\n`);
    if (error.hint) writeErr(`${style.dim("hint:")} ${error.hint}\n`);
    return error.exitCode;
  }
  if (error instanceof Deno.errors.PermissionDenied) {
    writeErr(`${style.red("{{name}}:")} permission denied: ${error.message}\n`);
    return ExitCode.IO;
  }
  const detail = error instanceof Error ? error.stack ?? error.message : String(error);
  writeErr(`${style.red("{{name}}:")} unexpected error: ${detail}\n`);
  return ExitCode.IO;
}

/** Finds the command name, skipping global flags that consume a following value. */
function locateCommand(
  argv: string[],
  specs: OptionSpec[],
): { name: string; index: number } | undefined {
  const byName = new Map<string, OptionSpec>();
  const byAlias = new Map<string, OptionSpec>();
  for (const spec of specs) {
    byName.set(spec.name, spec);
    if (spec.alias) byAlias.set(spec.alias, spec);
  }

  let index = 0;
  while (index < argv.length) {
    const arg = argv[index];
    if (arg === "--") {
      const next = argv[index + 1];
      return next === undefined ? undefined : { name: next, index: index + 1 };
    }
    if (!arg.startsWith("-")) return { name: arg, index };
    if (arg.startsWith("--")) {
      const name = arg.slice(2).split("=")[0];
      const spec = byName.get(name) ??
        (name.startsWith("no-") ? byName.get(name.slice(3)) : undefined);
      index += spec && spec.type !== "boolean" && !arg.includes("=") ? 2 : 1;
      continue;
    }
    const spec = byAlias.get(arg[1]);
    index += spec && spec.type !== "boolean" ? (arg.length > 2 ? 1 : 2) : 1;
  }
  return undefined;
}

function withoutIndex(argv: string[], index: number): string[] {
  return [...argv.slice(0, index), ...argv.slice(index + 1)];
}

function helpText(style: Style, command?: Command): string {
  if (command) {
    const lines = [
      `${style.bold(`{{name}} ${command.name}`)} — ${command.summary}`,
      "",
    ];
    if (command.details) lines.push(command.details, "");
    lines.push(
      style.bold("Usage"),
      `  ${command.usage || `{{name}} ${command.name}`}`,
      "",
    );
    if (command.aliases.length > 0) {
      lines.push(`Aliases: ${command.aliases.join(", ")}`, "");
    }
    if (command.examples.length > 0) {
      lines.push(style.bold("Examples"));
      for (const example of command.examples) lines.push(`  ${example}`);
      lines.push("");
    }
    lines.push(
      style.bold("Options"),
      ...formatOptions([...command.options, ...globalOptions()]),
    );
    return lines.join("\n");
  }

  const lines = [
    `${style.bold(`{{name}} ${VERSION}`)} — {{tagline}}`,
    "",
    style.bold("Usage"),
    "  {{name}} <command> [options]",
    "  {{name}} help <command>",
    "",
    style.bold("Commands"),
  ];
  const width = Math.max(...commands.map((item) => item.name.length)) + 2;
  for (const item of commands) {
    lines.push(`  ${padColumn(item.name, width)}${item.summary}`);
  }
  lines.push("", style.bold("Options"), ...formatOptions(globalOptions()));
  return lines.join("\n");
}

function formatOptions(options: OptionSpec[]): string[] {
  const labels = options.map((spec) =>
    `${spec.alias ? `-${spec.alias}, ` : "    "}--${spec.name}${
      spec.placeholder ? ` ${spec.placeholder}` : ""
    }`
  );
  const width = Math.max(...labels.map((label) => label.length));
  return options.map((spec, index) => `  ${padColumn(labels[index], width)}  ${spec.description}`);
}
