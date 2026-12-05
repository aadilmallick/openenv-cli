import { Command, type CommandContext, type CommandOutput } from "../command.ts";

export class UnsetCommand extends Command {
  readonly name = "unset";
  readonly summary = "Remove a key";
  override readonly usage = "{{name}} unset <key>";
  override readonly examples = ["{{name}} unset API_TOKEN"];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const key = ctx.args.requirePositional(0, "key");
    const removed = ctx.store.unset(key);
    if (removed) await ctx.store.save();

    // Idempotent: removing an absent key succeeds and says so.
    return {
      text: removed ? `Removed ${key}` : `${key} was not set`,
      data: { key, removed },
    };
  }
}
