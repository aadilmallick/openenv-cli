import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { NotFoundError } from "../errors.ts";

export class GetCommand extends Command {
  readonly name = "get";
  readonly summary = "Print one stored value";
  override readonly usage = "{{name}} get <key>";
  override readonly examples = [
    "{{name}} get API_URL",
    "{{name}} get API_URL --json",
  ];

  execute(ctx: CommandContext): CommandOutput {
    const key = ctx.args.requirePositional(0, "key");
    const value = ctx.store.get(key);
    if (value === undefined) {
      throw new NotFoundError(
        `Key "${key}" is not set in ${ctx.store.configPath}.`,
        `Run \`{{name}} list\` to see the available keys.`,
      );
    }

    return { text: value, data: { key, value } };
  }
}
