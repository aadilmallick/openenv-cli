import { dirname, join, resolve } from "node:path";
import {
  CONFIG_FILENAME,
  encryptedPathFor,
  type EnvFileConfig,
  loadConfigFile,
  type OpenEnvConfig,
  resolveEnvFile,
  saveConfigFile,
} from "./config.ts";
import { DotenvDocument } from "./dotenv.ts";
import { ConfigError, UsageError } from "./errors.ts";
import { DEFAULT_MASK_OPTIONS, type MaskOptions } from "./mask.ts";
import { findUp, normalizeRelativePath, resolveInside } from "./paths.ts";
import { pathExists, readTextIfExists, writeTextFile } from "./util.ts";
import { Vault } from "./vault.ts";

export interface ProjectOptions {
  cwd?: string;
  root?: string;
  configPath?: string;
  passphrase?: string;
  keyFile?: string;
  interactive?: boolean;
}

export interface EnvFileInfo {
  filepath: string;
  sensitive: boolean;
  encryptedPath: string;
  description?: string;
  tags: string[];
  requiredKeys: string[];
  /** "ok" | "empty" | "missing" | "unencrypted" | "locked" */
  status: string;
  keys: number | null;
}

/** A project is the directory that owns openenv.json plus everything it manages. */
export class Project {
  readonly root: string;
  readonly configPath: string;
  readonly #options: ProjectOptions;
  #config?: OpenEnvConfig;
  #vault?: Vault;

  private constructor(root: string, configPath: string, options: ProjectOptions) {
    this.root = root;
    this.configPath = configPath;
    this.#options = options;
  }

  /** Finds the nearest openenv.json, walking up from the working directory. */
  static async discover(options: ProjectOptions = {}): Promise<Project> {
    const cwd = resolve(options.cwd ?? Deno.cwd());
    if (options.root) {
      const root = resolve(cwd, options.root);
      const configPath = join(root, CONFIG_FILENAME);
      if (!(await pathExists(configPath))) {
        throw new ConfigError(
          `No openenv.json found in ${root}.`,
          undefined,
          "Run `openenv init`.",
        );
      }
      return new Project(root, configPath, options);
    }
    if (options.configPath) {
      const configPath = resolve(cwd, options.configPath);
      if (!(await pathExists(configPath))) {
        throw new ConfigError(
          `No openenv.json found at ${configPath}.`,
          undefined,
          "Run `openenv init`.",
        );
      }
      return new Project(dirname(configPath), configPath, options);
    }
    const found = await findUp(cwd, CONFIG_FILENAME);
    if (!found) {
      throw new ConfigError(
        "No openenv.json found in this directory or any parent.",
        undefined,
        "Run `openenv init` to create one.",
      );
    }
    return new Project(dirname(found), found, options);
  }

  /** Resolves the location `init` should write to, without requiring a config yet. */
  static async forInit(options: ProjectOptions = {}): Promise<Project> {
    const cwd = resolve(options.cwd ?? Deno.cwd());
    if (options.configPath) {
      const configPath = resolve(cwd, options.configPath);
      return new Project(dirname(configPath), configPath, options);
    }
    if (options.root) {
      const root = resolve(cwd, options.root);
      return new Project(root, join(root, CONFIG_FILENAME), options);
    }
    const found = await findUp(cwd, CONFIG_FILENAME);
    if (found) return new Project(dirname(found), found, options);
    return new Project(cwd, join(cwd, CONFIG_FILENAME), options);
  }

  get options(): ProjectOptions {
    return this.#options;
  }

  async config(): Promise<OpenEnvConfig> {
    if (!this.#config) {
      this.#config = await loadConfigFile(this.configPath);
    }
    return this.#config;
  }

  setConfig(config: OpenEnvConfig): void {
    this.#config = config;
  }

  async saveConfig(config?: OpenEnvConfig): Promise<void> {
    const target = config ?? (await this.config());
    await saveConfigFile(this.configPath, target);
    this.#config = target;
  }

  async vault(): Promise<Vault> {
    if (this.#vault) return this.#vault;
    const config = await this.config();
    this.#vault = new Vault({
      root: this.root,
      keyFile: this.#options.keyFile ?? config.secrets.keyFile,
      iterations: config.secrets.kdfIterations,
      keySource: config.secrets.keySource,
      passphrase: this.#options.passphrase,
      interactive: this.#options.interactive ?? true,
    });
    return this.#vault;
  }

  async maskOptions(): Promise<MaskOptions> {
    const config = await this.config();
    return {
      ...DEFAULT_MASK_OPTIONS,
      character: config.output.maskCharacter,
      keepStart: config.output.maskKeepStart,
      keepEnd: config.output.maskKeepEnd,
    };
  }

  async file(reference?: string): Promise<EnvFileConfig> {
    const config = await this.config();
    if (!reference) {
      if (!config.defaultEnvFile) {
        throw new UsageError(
          "No env file given and openenv.json has no defaultEnvFile.",
          `Registered files: ${config.envFiles.map((entry) => entry.filepath).join(", ")}`,
        );
      }
      return resolveEnvFile(config, config.defaultEnvFile);
    }
    return resolveEnvFile(config, reference);
  }

  async addFile(entry: EnvFileConfig): Promise<OpenEnvConfig> {
    const config = await this.config();
    const next: OpenEnvConfig = { ...config, envFiles: [...config.envFiles, entry] };
    if (!next.defaultEnvFile) next.defaultEnvFile = entry.filepath;
    await this.saveConfig(next);
    return next;
  }

  async removeFile(filepath: string): Promise<OpenEnvConfig> {
    const config = await this.config();
    const remaining = config.envFiles.filter((entry) => entry.filepath !== filepath);
    if (remaining.length === 0) {
      throw new ConfigError("openenv.json must keep at least one env file registered.");
    }
    const next: OpenEnvConfig = {
      ...config,
      envFiles: remaining,
      defaultEnvFile: config.defaultEnvFile === filepath
        ? remaining[0].filepath
        : config.defaultEnvFile,
    };
    await this.saveConfig(next);
    return next;
  }

  resolvePath(relativePath: string, label = "filepath"): string {
    return resolveInside(this.root, normalizeRelativePath(relativePath, label), label);
  }

  encryptedPathFor(entry: EnvFileConfig): string {
    return this.resolvePath(encryptedPathFor(entry), `${entry.filepath} encrypted path`);
  }

  plaintextPathFor(entry: EnvFileConfig): string {
    return this.resolvePath(entry.filepath);
  }

  /** Reads and decrypts an env file into an editable document. */
  async read(entry: EnvFileConfig): Promise<DotenvDocument> {
    if (!entry.sensitive) {
      const text = await readTextIfExists(this.plaintextPathFor(entry));
      return DotenvDocument.parse(text ?? "");
    }

    const encryptedPath = this.encryptedPathFor(entry);
    const payload = await readTextIfExists(encryptedPath);
    if (payload === undefined) {
      const plaintextPath = this.plaintextPathFor(entry);
      if (await pathExists(plaintextPath)) {
        throw new ConfigError(
          `${entry.filepath} is registered as sensitive but exists as plaintext.`,
          undefined,
          `Run \`openenv encrypt ${entry.filepath}\` to encrypt it, then delete the plaintext copy.`,
        );
      }
      return DotenvDocument.parse("");
    }
    if (!Vault.isEnvelope(payload)) {
      throw new ConfigError(
        `${entry.filepath} has no valid encrypted envelope at ${encryptedPathFor(entry)}.`,
        undefined,
        `Restore the file or re-create it with \`openenv set ${entry.filepath} <KEY> --stdin\`.`,
      );
    }
    const plaintext = await (await this.vault()).decrypt(payload);
    return DotenvDocument.parse(plaintext);
  }

  /** Writes (and encrypts, when sensitive) an env file document. */
  async write(entry: EnvFileConfig, document: DotenvDocument): Promise<void> {
    if (!entry.sensitive) {
      await writeTextFile(this.plaintextPathFor(entry), document.toString(), 0o600);
      return;
    }
    const payload = await (await this.vault()).encrypt(document.toString());
    await writeTextFile(this.encryptedPathFor(entry), payload, 0o600);
  }

  /** Metadata plus a best-effort key count for `openenv list`. */
  async describe(entry: EnvFileConfig): Promise<EnvFileInfo> {
    let status = "ok";
    let keys: number | null = null;

    if (entry.sensitive) {
      const encryptedExists = await pathExists(this.encryptedPathFor(entry));
      const plaintextExists = await pathExists(this.plaintextPathFor(entry));
      if (plaintextExists && !encryptedExists) {
        status = "unencrypted";
      } else if (!encryptedExists) {
        status = "empty";
        keys = 0;
      } else {
        // The encrypted envelope is always the source of truth, so a
        // materialized plaintext copy is reported but not treated as a leak.
        if (plaintextExists) status = "materialized";
        const vault = await this.vault();
        if (await vault.hasSilentMaterial()) {
          try {
            keys = (await this.read(entry)).size;
          } catch {
            status = "locked";
          }
        } else {
          status = "locked";
        }
      }
    } else {
      const exists = await pathExists(this.plaintextPathFor(entry));
      if (!exists) {
        status = "missing";
      } else {
        const document = await this.read(entry);
        keys = document.size;
        if (keys === 0) status = "empty";
      }
    }

    return {
      filepath: entry.filepath,
      sensitive: entry.sensitive,
      encryptedPath: encryptedPathFor(entry),
      description: entry.description,
      tags: entry.tags ?? [],
      requiredKeys: entry.requiredKeys ?? [],
      status,
      keys,
    };
  }
}
