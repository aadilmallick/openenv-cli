import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { ExitCode } from "../errors.ts";

export class HasCommand extends Command {
  readonly name = "has";
  readonly summary = "Check whether a key exists (exit 0 yes, exit 3 no)";
  override readonly usage = "openenv has <file> <key>";
  override readonly examples = [
    "openenv has .env DATABASE_URL",
    "openenv has .env.production STRIPE_KEY",
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const entry = await project.file(ctx.args.requirePositional(0, "file"));
    const key = ctx.args.requirePositional(1, "key");
    const document = await project.read(entry);
    const exists = document.has(key);
    const state = exists ? "set" : "not set";

    return {
      text: `${key} is ${state} in ${entry.filepath}`,
      data: { file: entry.filepath, key, exists },
      exitCode: exists ? ExitCode.Ok : ExitCode.NotFound,
    };
  }
}
