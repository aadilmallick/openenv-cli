import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { UsageError } from "../errors.ts";
import { readAllStdin } from "../util.ts";

export class SetCommand extends Command {
  readonly name = "set";
  readonly summary = "Create or update a key";
  override readonly usage = "{{name}} set <key> [value] [options]";
  override readonly details =
    "Omit the value and pass --stdin when the value is sensitive: it stays out of shell history and\n" +
    "process listings.";
  override readonly examples = [
    "{{name}} set API_URL https://api.example.com",
    "printf '%s' \"$TOKEN\" | {{name}} set API_TOKEN --stdin",
  ];
  override readonly options: OptionSpec[] = [
    {
      name: "stdin",
      type: "boolean",
      description: "Read the value from stdin",
    },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const key = ctx.args.requirePositional(0, "key");
    const fromStdin = ctx.args.boolean("stdin");
    const positional = ctx.args.positionalAt(1);

    let value = positional;
    if (fromStdin) {
      if (positional !== undefined) {
        throw new UsageError(
          "Pass a value or --stdin, not both.",
          "Pipe the value instead of inlining it.",
        );
      }
      value = await readAllStdin();
    }
    if (value === undefined) {
      throw new UsageError(
        "Missing the value to store.",
        `Use \`{{name}} set ${key} <value>\` or \`printf '%s' "$VALUE" | {{name}} set ${key} --stdin\`.`,
      );
    }

    const existed = ctx.store.has(key);
    ctx.store.set(key, value);
    await ctx.store.save();

    // Never echo the value: confirm the key and the action only.
    return {
      text: `${existed ? "Updated" : "Added"} ${key}`,
      data: { key, updated: existed },
    };
  }
}
