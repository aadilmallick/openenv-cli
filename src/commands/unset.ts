import { Command, type CommandContext, type CommandOutput } from "../command.ts";

export class UnsetCommand extends Command {
  readonly name = "unset";
  readonly summary = "Delete a key from an env file";
  override readonly usage = "openenv unset <file> <key>";
  override readonly aliases = ["delete", "rm-key"];
  override readonly examples = ["openenv unset .env LEGACY_FLAG"];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const entry = await project.file(ctx.args.requirePositional(0, "file"));
    const key = ctx.args.requirePositional(1, "key");

    const document = await project.read(entry);
    const removed = document.delete(key);
    if (removed) await project.write(entry, document);

    return {
      text: removed
        ? `Removed ${key} from ${entry.filepath}.`
        : `${key} was not present in ${entry.filepath}.`,
      data: { file: entry.filepath, key, removed },
    };
  }
}
