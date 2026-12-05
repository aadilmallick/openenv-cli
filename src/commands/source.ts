import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { formatDotenvValue } from "../dotenv.ts";
import { UsageError } from "../errors.ts";

export class SourceCommand extends Command {
  readonly name = "source";
  readonly summary = "Print env values as shell exports or dotenv";
  override readonly usage = "openenv source [options] <file>";
  override readonly details = 'Designed for `eval "$(openenv source <file>)"`.\n' +
    "Sensitive files require --reveal because this writes secrets to stdout.";
  override readonly examples = [
    'eval "$(openenv source .env)"',
    "openenv source .env --format dotenv > .env.snapshot",
    "openenv source .env --prefix APP_ --format json",
  ];
  override readonly options: OptionSpec[] = [
    {
      name: "format",
      type: "string",
      description: "shell, dotenv, or json",
      placeholder: "<format>",
      default: "shell",
    },
    {
      name: "reveal",
      type: "boolean",
      description: "Allow printing values from a sensitive env file",
    },
    {
      name: "prefix",
      type: "string",
      description: "Prefix every variable name",
      placeholder: "<prefix>",
    },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const entry = await project.file(ctx.args.requirePositional(0, "file"));
    const format = (ctx.args.string("format") ?? "shell").toLowerCase();
    if (!["shell", "dotenv", "json"].includes(format)) {
      throw new UsageError(`Unknown --format "${format}".`, "Use shell, dotenv, or json.");
    }

    if (entry.sensitive && !ctx.args.boolean("reveal")) {
      throw new UsageError(
        `Refusing to print secret values from ${entry.filepath}.`,
        `Run a command with them instead: openenv exec ${entry.filepath} -- <command>\n` +
          "Or pass --reveal if you really need the plaintext on stdout.",
      );
    }

    const document = await project.read(entry);
    const prefix = ctx.args.string("prefix") ?? "";
    const record = document.toRecord();
    const prefixed: Record<string, string> = {};
    for (const [key, value] of Object.entries(record)) prefixed[`${prefix}${key}`] = value;

    let text: string;
    if (format === "json") {
      text = JSON.stringify(prefixed, null, 2) + "\n";
    } else if (format === "dotenv") {
      text = Object.entries(prefixed).map(([key, value]) => `${key}=${formatDotenvValue(value)}`)
        .join("\n");
    } else {
      text = Object.entries(prefixed)
        .map(([key, value]) => `export ${key}=${shellQuote(value)}`)
        .join("\n");
    }
    if (text.length > 0 && !text.endsWith("\n")) text += "\n";

    return { text };
  }
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
