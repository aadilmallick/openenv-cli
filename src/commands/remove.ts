import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { encryptedPathFor } from "../config.ts";
import { removeFileIfExists } from "../util.ts";

export class RemoveCommand extends Command {
  readonly name = "remove";
  readonly summary = "Unregister an env file from openenv.json";
  override readonly usage = "openenv remove [options] <file>";
  override readonly aliases = ["rm"];
  override readonly examples = [
    "openenv remove .env.local",
    "openenv remove .env.production --delete",
  ];
  override readonly options: OptionSpec[] = [
    {
      name: "delete",
      type: "boolean",
      description: "Also delete the env file (and its encrypted envelope)",
    },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const entry = await project.file(ctx.args.requirePositional(0, "file"));
    const config = await project.removeFile(entry.filepath);

    const deleted: string[] = [];
    if (ctx.args.boolean("delete")) {
      const encrypted = project.encryptedPathFor(entry);
      if (await removeFileIfExists(encrypted)) deleted.push(encryptedPathFor(entry));
      const plaintext = project.plaintextPathFor(entry);
      if (await removeFileIfExists(plaintext)) deleted.push(entry.filepath);
    }

    const lines = [`Removed ${entry.filepath} from openenv.json.`];
    for (const file of deleted) lines.push(`Deleted ${file}.`);
    if (!ctx.args.boolean("delete")) lines.push("Files on disk were left untouched.");

    return {
      text: lines.join("\n"),
      data: {
        removed: entry.filepath,
        deleted,
        defaultEnvFile: config.defaultEnvFile,
      },
    };
  }
}
