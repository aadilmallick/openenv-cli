import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { NotFoundError } from "../errors.ts";
import { maskValue } from "../mask.ts";

export class GetCommand extends Command {
  readonly name = "get";
  readonly summary = "Print one env value (masked for sensitive files)";
  override readonly usage = "openenv get [options] <file> <key>";
  override readonly details =
    "Values from sensitive env files are masked unless --reveal is passed.\n" +
    "Prefer `openenv exec` when a program needs the real value.";
  override readonly examples = [
    "openenv get .env API_URL",
    "openenv get .env.production STRIPE_KEY --reveal",
  ];
  override readonly options: OptionSpec[] = [
    {
      name: "reveal",
      type: "boolean",
      description: "Print the real value of a sensitive env file",
    },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const entry = await project.file(ctx.args.requirePositional(0, "file"));
    const key = ctx.args.requirePositional(1, "key");
    const reveal = ctx.args.boolean("reveal");

    const document = await project.read(entry);
    const value = document.get(key);
    if (value === undefined) {
      throw new NotFoundError(
        `Key "${key}" is not set in ${entry.filepath}.`,
        `Run \`openenv keys ${entry.filepath}\` to list keys.`,
      );
    }

    const masked = entry.sensitive && !reveal;
    const printed = masked ? maskValue(value, await project.maskOptions()) : value;
    if (masked && !ctx.quiet && !ctx.json) {
      ctx.stderr(`note: ${key} is masked. Pass --reveal to print it.\n`);
    }

    return {
      text: printed,
      data: {
        file: entry.filepath,
        key,
        sensitive: entry.sensitive,
        revealed: !masked,
        value: printed,
      },
    };
  }
}
