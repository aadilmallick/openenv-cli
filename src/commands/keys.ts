import { Command, type CommandContext, type CommandOutput } from "../command.ts";

export class KeysCommand extends Command {
  readonly name = "keys";
  readonly summary = "List variable names in an env file (no values)";
  override readonly usage = "openenv keys [file]";
  override readonly examples = ["openenv keys", "openenv keys .env.production --json"];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const entry = await project.file(ctx.args.positionalAt(0));
    const document = await project.read(entry);
    const keys = document.keys();

    return {
      text: keys.join("\n"),
      data: { file: entry.filepath, sensitive: entry.sensitive, keys },
    };
  }
}
