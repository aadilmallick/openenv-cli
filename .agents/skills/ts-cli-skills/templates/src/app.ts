import { dirname, join, resolve } from "node:path";
import { ConfigError } from "./errors.ts";
import { readTextIfExists } from "./util.ts";

export const CONFIG_FILENAME = "{{name}}.json";
export const CONFIG_VERSION = 1;

export interface StoreConfig {
  version: number;
  entries: Record<string, string>;
}

export interface StoreOptions {
  cwd?: string;
  root?: string;
  configPath?: string;
}

/**
 * The domain object. Replace `entries` with your real state, but keep the discovery rules:
 * walk upward, honor --root/--config, and write atomically.
 */
export class Store {
  readonly root: string;
  readonly configPath: string;
  #config: StoreConfig;

  private constructor(root: string, configPath: string, config: StoreConfig) {
    this.root = root;
    this.configPath = configPath;
    this.#config = config;
  }

  /** Finds the nearest config by walking up from cwd. */
  static async discover(options: StoreOptions = {}): Promise<Store> {
    const cwd = resolve(options.cwd ?? Deno.cwd());

    if (options.configPath) {
      const configPath = resolve(cwd, options.configPath);
      return new Store(
        dirname(configPath),
        configPath,
        await loadConfig(configPath),
      );
    }
    if (options.root) {
      const root = resolve(cwd, options.root);
      const configPath = join(root, CONFIG_FILENAME);
      return new Store(root, configPath, await loadConfig(configPath));
    }

    const found = await findUp(cwd, CONFIG_FILENAME);
    if (!found) {
      throw new ConfigError(
        `No ${CONFIG_FILENAME} found in ${cwd} or any parent directory.`,
        undefined,
        `Run \`{{name}} init\` to create one.`,
      );
    }
    return new Store(dirname(found), found, await loadConfig(found));
  }

  /** Builds an unread store for `init`; no config file is required yet. */
  static forInit(options: StoreOptions = {}): Store {
    const cwd = resolve(options.cwd ?? Deno.cwd());
    const configPath = options.configPath
      ? resolve(cwd, options.configPath)
      : join(options.root ? resolve(cwd, options.root) : cwd, CONFIG_FILENAME);
    return new Store(dirname(configPath), configPath, {
      version: CONFIG_VERSION,
      entries: {},
    });
  }

  async exists(): Promise<boolean> {
    return (await readTextIfExists(this.configPath)) !== undefined;
  }

  /** Keys in insertion order. */
  keys(): string[] {
    return Object.keys(this.#config.entries);
  }

  get(key: string): string | undefined {
    return this.#config.entries[key];
  }

  has(key: string): boolean {
    return Object.hasOwn(this.#config.entries, key);
  }

  set(key: string, value: string): void {
    this.#config.entries[key] = value;
  }

  unset(key: string): boolean {
    if (!this.has(key)) return false;
    delete this.#config.entries[key];
    return true;
  }

  entries(): [string, string][] {
    return Object.entries(this.#config.entries);
  }

  async save(): Promise<void> {
    const temporary = `${this.configPath}.tmp-${crypto.randomUUID()}`;
    await Deno.writeTextFile(
      temporary,
      JSON.stringify(this.#config, null, 2) + "\n",
    );
    await Deno.rename(temporary, this.configPath);
  }

  toJSON(): StoreConfig & { root: string; config: string } {
    return { root: this.root, config: this.configPath, ...this.#config };
  }
}

async function loadConfig(path: string): Promise<StoreConfig> {
  const text = await readTextIfExists(path);
  if (text === undefined) {
    throw new ConfigError(
      `No config found at ${path}.`,
      undefined,
      `Run \`{{name}} init\` to create one.`,
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(
      `${path} is not valid JSON: ${(error as Error).message}`,
    );
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new ConfigError(`${path} must contain a JSON object.`);
  }

  const record = raw as Record<string, unknown>;
  const version = record.version ?? CONFIG_VERSION;
  if (version !== CONFIG_VERSION) {
    throw new ConfigError(
      `${path} uses config version ${String(version)}, but this build supports ${CONFIG_VERSION}.`,
    );
  }

  const entriesRaw = record.entries ?? {};
  if (
    typeof entriesRaw !== "object" || entriesRaw === null ||
    Array.isArray(entriesRaw)
  ) {
    throw new ConfigError(
      `${path}: "entries" must be an object of string values.`,
    );
  }
  const entries: Record<string, string> = {};
  for (
    const [key, value] of Object.entries(entriesRaw as Record<string, unknown>)
  ) {
    if (typeof value !== "string") {
      throw new ConfigError(`${path}: entries["${key}"] must be a string.`);
    }
    entries[key] = value;
  }

  return { version: CONFIG_VERSION, entries };
}

async function findUp(
  start: string,
  filename: string,
): Promise<string | undefined> {
  let current = resolve(start);
  while (true) {
    const candidate = join(current, filename);
    try {
      if ((await Deno.stat(candidate)).isFile) return candidate;
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}
