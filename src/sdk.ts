import type { EnvFileConfig, OpenEnvConfig } from "./config.ts";
import { maskValue } from "./mask.ts";
import { type EnvFileInfo, Project, type ProjectOptions } from "./project.ts";

export type { EnvFileConfig, EnvFileInfo, OpenEnvConfig };
export type OpenEnvOptions = ProjectOptions;

export interface ApplyOptions {
  /** Skip variables already present in the process environment. Defaults to overriding. */
  override?: boolean;
  /** Only apply these keys. */
  only?: string[];
  /** Prefix applied to the variable name, e.g. "APP_". */
  prefix?: string;
}

export interface ExecOptions {
  /** Working directory for the child process. */
  cwd?: string;
  /** Clear the inherited environment, keeping only PATH, HOME, and similar. */
  cleanEnv?: boolean;
}

/**
 * Programmatic access to the env files registered in openenv.json.
 *
 * ```ts
 * const env = await OpenEnv.load();
 * await env.apply();                       // decrypt + Deno.env.set for the default file
 * const token = await env.get(".env", "API_TOKEN");
 * console.log(await env.getMasked(".env", "API_TOKEN")); // safe to log
 * ```
 */
export class OpenEnv {
  readonly #project: Project;
  readonly #config: OpenEnvConfig;

  private constructor(project: Project, config: OpenEnvConfig) {
    this.#project = project;
    this.#config = config;
  }

  static async load(options: OpenEnvOptions = {}): Promise<OpenEnv> {
    const project = await Project.discover({
      ...options,
      interactive: options.interactive ?? false,
    });
    return new OpenEnv(project, await project.config());
  }

  get config(): OpenEnvConfig {
    return this.#config;
  }

  get root(): string {
    return this.#project.root;
  }

  get configPath(): string {
    return this.#project.configPath;
  }

  /** Registered env files and their metadata. */
  files(): EnvFileConfig[] {
    return this.#config.envFiles.map((entry) => ({ ...entry }));
  }

  /** Registered env files plus on-disk status and key counts. */
  async inspect(): Promise<EnvFileInfo[]> {
    const infos: EnvFileInfo[] = [];
    for (const entry of this.#config.envFiles) {
      infos.push(await this.#project.describe(entry));
    }
    return infos;
  }

  async keys(reference?: string): Promise<string[]> {
    const entry = await this.#project.file(reference);
    const document = await this.#project.read(entry);
    return document.keys();
  }

  async has(reference: string | undefined, key: string): Promise<boolean> {
    const entry = await this.#project.file(reference);
    const document = await this.#project.read(entry);
    return document.has(key);
  }

  /** Returns the real value. Never log this for sensitive env files. */
  async get(reference: string | undefined, key: string): Promise<string | undefined> {
    const entry = await this.#project.file(reference);
    const document = await this.#project.read(entry);
    return document.get(key);
  }

  /** Returns a masked value, safe to log or echo back to a user. */
  async getMasked(reference: string | undefined, key: string): Promise<string | undefined> {
    const entry = await this.#project.file(reference);
    const document = await this.#project.read(entry);
    const value = document.get(key);
    if (value === undefined) return undefined;
    if (!entry.sensitive) return value;
    return maskValue(value, await this.#project.maskOptions());
  }

  async all(reference?: string): Promise<Record<string, string>> {
    const entry = await this.#project.file(reference);
    const document = await this.#project.read(entry);
    return document.toRecord();
  }

  /** All values with secrets masked. Use for diagnostics, not for configuration. */
  async allMasked(reference?: string): Promise<Record<string, string>> {
    const entry = await this.#project.file(reference);
    const document = await this.#project.read(entry);
    const record = document.toRecord();
    if (!entry.sensitive) return record;
    const maskOptions = await this.#project.maskOptions();
    const masked: Record<string, string> = {};
    for (const [key, value] of Object.entries(record)) {
      masked[key] = maskValue(value, maskOptions);
    }
    return masked;
  }

  async set(reference: string | undefined, key: string, value: string): Promise<void> {
    const entry = await this.#project.file(reference);
    const document = await this.#project.read(entry);
    document.set(key, value);
    await this.#project.write(entry, document);
  }

  async unset(reference: string | undefined, key: string): Promise<boolean> {
    const entry = await this.#project.file(reference);
    const document = await this.#project.read(entry);
    const removed = document.delete(key);
    if (removed) await this.#project.write(entry, document);
    return removed;
  }

  /**
   * Loads an env file into `Deno.env` so the rest of the process can use
   * `Deno.env.get(key)` normally. Returns the variable names that were applied.
   */
  async apply(reference?: string, options: ApplyOptions = {}): Promise<string[]> {
    const record = await this.all(reference);
    const applied: string[] = [];
    for (const [key, value] of Object.entries(record)) {
      if (options.only && !options.only.includes(key)) continue;
      const name = `${options.prefix ?? ""}${key}`;
      if (options.override === false && Deno.env.get(name) !== undefined) continue;
      Deno.env.set(name, value);
      applied.push(name);
    }
    return applied;
  }

  /** Runs a program with the env file injected, returning its exit code. */
  async exec(
    reference: string | undefined,
    program: string,
    args: string[] = [],
    options: ExecOptions = {},
  ): Promise<number> {
    const record = await this.all(reference);
    const env = options.cleanEnv
      ? { ...minimalEnv(), ...record }
      : { ...Deno.env.toObject(), ...record };
    const child = new Deno.Command(program, {
      args,
      env,
      cwd: options.cwd,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    });
    return (await child.spawn().status).code;
  }

  toJSON(): Record<string, unknown> {
    return {
      root: this.#project.root,
      config: this.#project.configPath,
      defaultEnvFile: this.#config.defaultEnvFile,
      envFiles: this.#config.envFiles.map((entry) => ({
        filepath: entry.filepath,
        sensitive: entry.sensitive,
      })),
    };
  }

  [Symbol.for("Deno.customInspect")](): string {
    const files = this.#config.envFiles.map((entry) =>
      `${entry.filepath}${entry.sensitive ? " (sensitive)" : ""}`
    );
    return `OpenEnv { root: ${JSON.stringify(this.#project.root)}, files: [${files.join(", ")}] }`;
  }
}

export async function loadOpenEnv(options: OpenEnvOptions = {}): Promise<OpenEnv> {
  return await OpenEnv.load(options);
}

function minimalEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ["PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR"]) {
    const value = Deno.env.get(key);
    if (value !== undefined) env[key] = value;
  }
  return env;
}
