import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import type { EnvFileConfig } from "../config.ts";
import { DotenvDocument } from "../dotenv.ts";
import { UsageError } from "../errors.ts";
import { normalizeRelativePath } from "../paths.ts";
import { pathExists, removeFileIfExists, writeTextFile } from "../util.ts";
import { readTextIfExists } from "../util.ts";

export class AddCommand extends Command {
  readonly name = "add";
  readonly summary = "Register an env file in openenv.json";
  override readonly usage = "openenv add [options] <file>";
  override readonly details =
    "Existing plaintext contents are encrypted immediately when --sensitive is used,\n" +
    "and the plaintext copy is removed after the encrypted envelope is written.";
  override readonly examples = [
    "openenv add .env.local",
    "openenv add .env.production --sensitive --tag prod --required-key DATABASE_URL",
    "openenv add .env --default",
  ];
  override readonly options: OptionSpec[] = [
    { name: "sensitive", type: "boolean", description: "Store this env file encrypted" },
    {
      name: "description",
      type: "string",
      description: "Human description",
      placeholder: "<text>",
    },
    {
      name: "tag",
      type: "string[]",
      description: "Tag for organization (repeatable)",
      placeholder: "<tag>",
    },
    {
      name: "encrypted-path",
      type: "string",
      description: "Where the encrypted envelope lives",
      placeholder: "<path>",
    },
    {
      name: "required-key",
      type: "string[]",
      description: "Key that must be present (repeatable)",
      placeholder: "<KEY>",
    },
    { name: "default", type: "boolean", description: "Make this the default env file" },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const filepath = normalizeRelativePath(
      ctx.args.requirePositional(0, "file", "Example: openenv add .env.local"),
      "env file",
    );
    project.resolvePath(filepath, "env file");

    const config = await project.config();
    const existing = config.envFiles.find((entry) => entry.filepath === filepath);
    if (existing) throw new UsageError(`"${filepath}" is already registered in openenv.json.`);

    const entry: EnvFileConfig = { filepath, sensitive: ctx.args.boolean("sensitive") };
    const description = ctx.args.string("description");
    if (description) entry.description = description;
    const tags = ctx.args.list("tag");
    if (tags.length > 0) entry.tags = tags;
    const requiredKeys = ctx.args.list("required-key");
    if (requiredKeys.length > 0) entry.requiredKeys = requiredKeys;
    const encryptedPath = ctx.args.string("encrypted-path");
    if (encryptedPath) {
      entry.encryptedPath = normalizeRelativePath(encryptedPath, "encrypted path");
      if (entry.encryptedPath === filepath) {
        throw new UsageError("--encrypted-path must differ from the env file path.");
      }
    }

    const next = await project.addFile(entry);
    if (ctx.args.boolean("default")) {
      await project.saveConfig({ ...next, defaultEnvFile: filepath });
    }

    const notes: string[] = [
      `Registered ${filepath} (${entry.sensitive ? "encrypted" : "plaintext"}).`,
    ];
    const plaintextPath = project.plaintextPathFor(entry);

    if (entry.sensitive) {
      const text = await readTextIfExists(plaintextPath);
      if (text !== undefined) {
        if (text.trim() !== "") {
          await project.write(entry, DotenvDocument.parse(text));
          await removeFileIfExists(plaintextPath);
          notes.push(
            `Encrypted ${text.split("\n").length - 1} line(s) into ${entry.encryptedPath}.`,
          );
          notes.push(`Removed the plaintext copy at ${filepath}.`);
        } else {
          await removeFileIfExists(plaintextPath);
        }
      }
    } else if (!(await pathExists(plaintextPath))) {
      await writeTextFile(plaintextPath, "", 0o600);
      notes.push(`Created empty ${filepath}.`);
    }

    return {
      text: notes.join("\n"),
      data: {
        file: entry,
        defaultEnvFile: ctx.args.boolean("default") ? filepath : next.defaultEnvFile,
      },
    };
  }
}
