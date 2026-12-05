import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import type { EnvFileConfig } from "../config.ts";
import { DotenvDocument } from "../dotenv.ts";
import { NotFoundError, UsageError } from "../errors.ts";
import { pathExists, readTextIfExists, removeFileIfExists } from "../util.ts";

export class EncryptCommand extends Command {
  readonly name = "encrypt";
  readonly summary = "Encrypt an existing plaintext env file";
  override readonly usage = "openenv encrypt [options] <file>";
  override readonly details =
    "Marks the env file sensitive, writes the encrypted envelope, and removes the\n" +
    "plaintext copy unless --keep-plaintext is passed.";
  override readonly examples = [
    "openenv encrypt .env.production",
    "openenv encrypt .env.local --keep-plaintext",
  ];
  override readonly options: OptionSpec[] = [
    { name: "keep-plaintext", type: "boolean", description: "Leave the plaintext file in place" },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const entry = await project.file(ctx.args.requirePositional(0, "file"));
    if (entry.sensitive) {
      throw new UsageError(`"${entry.filepath}" is already registered as sensitive.`);
    }

    const plaintextPath = project.plaintextPathFor(entry);
    if (!(await pathExists(plaintextPath))) {
      throw new NotFoundError(`No plaintext env file at ${entry.filepath}.`);
    }
    const text = (await readTextIfExists(plaintextPath)) ?? "";
    const document = DotenvDocument.parse(text);

    const next: EnvFileConfig = { ...entry, sensitive: true };
    await project.write(next, document);

    const config = await project.config();
    await project.saveConfig({
      ...config,
      envFiles: config.envFiles.map((item) => item.filepath === entry.filepath ? next : item),
    });

    const kept = ctx.args.boolean("keep-plaintext");
    if (!kept) await removeFileIfExists(plaintextPath);

    const lines = [
      `Encrypted ${entry.filepath} into ${next.encryptedPath ?? `${entry.filepath}.enc`}.`,
      `Keys encrypted: ${document.size}`,
    ];
    lines.push(
      kept
        ? `Plaintext copy left at ${entry.filepath} (do not commit it).`
        : `Removed the plaintext copy at ${entry.filepath}.`,
    );
    if (config.secrets.keySource === "auto") {
      lines.push(`Key material: ${config.secrets.keyFile} or OPENENV_PASSPHRASE.`);
    }

    return {
      text: lines.join("\n"),
      data: {
        file: next,
        encryptedPath: next.encryptedPath ?? `${entry.filepath}.enc`,
        keys: document.size,
        plaintextKept: kept,
      },
    };
  }
}
