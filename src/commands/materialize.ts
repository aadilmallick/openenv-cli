import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { UsageError } from "../errors.ts";
import { pathExists, writeTextFile } from "../util.ts";

export class MaterializeCommand extends Command {
  readonly name = "materialize";
  readonly summary = "Write a plaintext .env copy for tools that require one";
  override readonly usage = "openenv materialize [options] <file>";
  override readonly details =
    "The encrypted envelope stays the source of truth; openenv keeps reading it.\n" +
    "The plaintext copy is for docker compose, dotenv loaders, and similar tools.";
  override readonly examples = [
    "openenv materialize .env.production --reveal",
    "openenv materialize .env --force",
  ];
  override readonly options: OptionSpec[] = [
    { name: "reveal", type: "boolean", description: "Required for sensitive env files" },
    { name: "force", type: "boolean", description: "Overwrite an existing plaintext file" },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const entry = await project.file(ctx.args.requirePositional(0, "file"));
    if (entry.sensitive && !ctx.args.boolean("reveal")) {
      throw new UsageError(
        `Refusing to write secrets from ${entry.filepath} in plaintext.`,
        "Pass --reveal to confirm you want a plaintext copy on disk.",
      );
    }

    const target = project.plaintextPathFor(entry);
    if ((await pathExists(target)) && !ctx.args.boolean("force")) {
      throw new UsageError(
        `${entry.filepath} already exists on disk.`,
        "Pass --force to overwrite it.",
      );
    }

    const document = await project.read(entry);
    await writeTextFile(target, document.toString(), 0o600);

    return {
      text: [
        `Wrote ${document.size} key(s) to ${entry.filepath}.`,
        "This plaintext copy is not managed; do not commit it.",
      ].join("\n"),
      data: { file: entry.filepath, keys: document.size, plaintext: true },
    };
  }
}
