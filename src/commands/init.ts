import { join } from "node:path";
import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import {
  CONFIG_VERSION,
  defaultOutputConfig,
  type EnvFileConfig,
  type OpenEnvConfig,
  type SecretsConfig,
} from "../config.ts";
import { DotenvDocument } from "../dotenv.ts";
import { ConfigError, UsageError } from "../errors.ts";
import { normalizeRelativePath } from "../paths.ts";
import { pathExists, readTextIfExists, removeFileIfExists, writeTextFile } from "../util.ts";
import { newKeyMaterial } from "../vault.ts";

export class InitCommand extends Command {
  readonly name = "init";
  readonly summary = "Create openenv.json and register your env files";
  override readonly usage = "openenv init [options]";
  override readonly requiresConfig = false;
  override readonly details =
    "Creates openenv.json in the current directory (or the nearest existing one),\n" +
    "a local encryption key file, and any env files you register.";
  override readonly examples = [
    "openenv init",
    "openenv init --sensitive .env.production --file .env.development",
    "openenv init --passphrase --sensitive .env.secret",
  ];
  override readonly options: OptionSpec[] = [
    {
      name: "file",
      type: "string[]",
      description: "Plaintext env file to create and register",
      placeholder: "<path>",
    },
    {
      name: "sensitive",
      type: "string[]",
      description: "Sensitive env file to register (encrypted at rest)",
      placeholder: "<path>",
    },
    { name: "default", type: "string", description: "Default env file", placeholder: "<path>" },
    {
      name: "key-file",
      type: "string",
      description: "Local key file path",
      placeholder: "<path>",
      default: ".openenv.key",
    },
    { name: "iterations", type: "string", description: "PBKDF2 iterations", placeholder: "<n>" },
    {
      name: "passphrase",
      type: "boolean",
      description: "Require OPENENV_PASSPHRASE instead of creating a key file",
    },
    { name: "force", type: "boolean", description: "Overwrite an existing openenv.json" },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    if (await pathExists(project.configPath)) {
      if (!ctx.args.boolean("force")) {
        throw new ConfigError(
          `openenv.json already exists at ${project.configPath}.`,
          undefined,
          "Use --force to overwrite it.",
        );
      }
    }

    const plain = ctx.args.list("file");
    const sensitive = ctx.args.list("sensitive");
    if (plain.length === 0 && sensitive.length === 0) plain.push(".env");

    const entries: EnvFileConfig[] = [];
    const seen = new Set<string>();
    const addEntry = (input: string, isSensitive: boolean) => {
      const filepath = normalizeRelativePath(input, "env file");
      project.resolvePath(filepath, "env file");
      if (seen.has(filepath)) {
        throw new UsageError(`"${filepath}" was given more than once.`);
      }
      seen.add(filepath);
      entries.push({ filepath, sensitive: isSensitive });
    };
    for (const file of plain) addEntry(file, false);
    for (const file of sensitive) addEntry(file, true);

    const keyFile = normalizeRelativePath(
      ctx.args.string("key-file") ?? ".openenv.key",
      "key file",
    );
    const iterations = this.#iterations(ctx.args.string("iterations"));
    const usePassphrase = ctx.args.boolean("passphrase");

    const defaultReference = ctx.args.string("default");
    const defaultEnvFile = defaultReference
      ? normalizeRelativePath(defaultReference, "default env file")
      : entries[0].filepath;
    if (!seen.has(defaultEnvFile)) {
      throw new UsageError(`--default "${defaultEnvFile}" is not one of the registered env files.`);
    }

    const secrets: SecretsConfig = {
      keySource: usePassphrase ? "passphrase" : "auto",
      keyFile,
      kdfIterations: iterations,
    };
    const config: OpenEnvConfig = {
      version: CONFIG_VERSION,
      defaultEnvFile,
      secrets,
      output: defaultOutputConfig(),
      envFiles: entries,
    };
    project.setConfig(config);

    const keyPath = join(project.root, keyFile);
    let keyFileCreated = false;
    if (!usePassphrase && !(await pathExists(keyPath))) {
      await writeTextFile(keyPath, newKeyMaterial() + "\n", 0o600);
      keyFileCreated = true;
    }
    await project.saveConfig(config);

    const created: string[] = [];
    for (const entry of entries) {
      if (entry.sensitive) {
        const plaintextPath = project.plaintextPathFor(entry);
        const existing = await readTextIfExists(plaintextPath);
        if (existing !== undefined && existing.trim() !== "") {
          await project.write(entry, DotenvDocument.parse(existing));
          await removeFileIfExists(plaintextPath);
          created.push(`${entry.filepath} (encrypted existing contents)`);
        }
      } else if (!(await pathExists(project.plaintextPathFor(entry)))) {
        await writeTextFile(project.plaintextPathFor(entry), "", 0o600);
        created.push(entry.filepath);
      }
    }

    const gitignoreUpdated = !usePassphrase && (await ensureGitignored(project.root, keyFile));

    const lines = [`Created openenv.json in ${project.root}`];
    lines.push(`  default env file: ${defaultEnvFile}`);
    lines.push(
      `  secrets: ${usePassphrase ? "OPENENV_PASSPHRASE" : `${keyFile} (local key file)`}`,
    );
    for (const entry of entries) {
      lines.push(
        `  registered: ${entry.filepath} ${entry.sensitive ? "(encrypted)" : "(plaintext)"}`,
      );
    }
    for (const file of created) lines.push(`  created: ${file}`);
    if (keyFileCreated) lines.push(`  created: ${keyFile}`);
    if (gitignoreUpdated) lines.push(`  updated: .gitignore (added ${keyFile})`);
    lines.push("");
    lines.push(`Next: openenv set ${defaultEnvFile} OPENENV_DEMO_KEY --stdin`);

    return {
      text: lines.join("\n"),
      data: {
        root: project.root,
        config: project.configPath,
        defaultEnvFile,
        keyFile: usePassphrase ? null : keyFile,
        keyFileCreated,
        envFiles: entries,
      },
    };
  }

  #iterations(raw: string | undefined): number {
    if (raw === undefined) return 210_000;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1_000) {
      throw new UsageError("--iterations must be an integer of at least 1000.");
    }
    return parsed;
  }
}

export async function ensureGitignored(root: string, entry: string): Promise<boolean> {
  const path = join(root, ".gitignore");
  const existing = (await readTextIfExists(path)) ?? "";
  // Git uses the last matching pattern. An earlier entry may be negated by a glob.
  const last = existing.split(/\r?\n/).findLast((line) => line !== "" && !line.startsWith("#"));
  if (last === entry || last === `/${entry}`) return false;
  const separator = existing.length === 0 ? "" : existing.endsWith("\n") ? "" : "\n";
  await writeTextFile(path, `${existing}${separator}${entry}\n`);
  return true;
}
