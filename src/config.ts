import { basename } from "./paths.ts";
import { ConfigError, NotFoundError } from "./errors.ts";
import { isRecord, writeTextFile } from "./util.ts";
import { normalizeRelativePath } from "./paths.ts";

export const CONFIG_FILENAME = "openenv.json";
export const CONFIG_VERSION = 1;

export type KeySource = "auto" | "keyfile" | "passphrase";

export interface EnvFileConfig {
  /** Path to the env file, relative to the directory holding openenv.json. */
  filepath: string;
  /** When true, values are stored encrypted and never printed without --reveal. */
  sensitive: boolean;
  /** Where the encrypted envelope lives for sensitive files. Defaults to `<filepath>.enc`. */
  encryptedPath?: string;
  description?: string;
  tags?: string[];
  /** Keys that `openenv list` will report as missing for this file. */
  requiredKeys?: string[];
}

export interface SecretsConfig {
  keySource: KeySource;
  keyFile: string;
  kdfIterations: number;
}

export interface OutputConfig {
  maskCharacter: string;
  maskKeepStart: number;
  maskKeepEnd: number;
}

export interface OpenEnvConfig {
  version: number;
  defaultEnvFile?: string;
  secrets: SecretsConfig;
  output: OutputConfig;
  envFiles: EnvFileConfig[];
}

export function defaultSecretsConfig(): SecretsConfig {
  return { keySource: "auto", keyFile: ".openenv.key", kdfIterations: 210_000 };
}

export function defaultOutputConfig(): OutputConfig {
  return { maskCharacter: "•", maskKeepStart: 3, maskKeepEnd: 4 };
}

export function encryptedPathFor(entry: EnvFileConfig): string {
  return entry.encryptedPath ?? `${entry.filepath}.enc`;
}

export function createConfig(envFiles: EnvFileConfig[]): OpenEnvConfig {
  return {
    version: CONFIG_VERSION,
    defaultEnvFile: envFiles[0]?.filepath,
    secrets: defaultSecretsConfig(),
    output: defaultOutputConfig(),
    envFiles,
  };
}

export function parseConfig(text: string, source: string = CONFIG_FILENAME): OpenEnvConfig {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`${source} is not valid JSON: ${(error as Error).message}`);
  }
  return normalizeConfig(raw, source);
}

export function normalizeConfig(raw: unknown, source: string = CONFIG_FILENAME): OpenEnvConfig {
  if (!isRecord(raw)) throw new ConfigError(`${source} must contain a JSON object.`);

  const version = raw.version ?? CONFIG_VERSION;
  if (typeof version !== "number" || version !== CONFIG_VERSION) {
    throw new ConfigError(
      `${source} uses config version ${
        String(version)
      }, but this openenv supports version ${CONFIG_VERSION}.`,
    );
  }

  if (!Array.isArray(raw.envFiles)) {
    throw new ConfigError(`${source} is missing an "envFiles" array.`);
  }
  const envFiles = raw.envFiles.map((item, index) => normalizeEnvFile(item, index, source));
  if (envFiles.length === 0) {
    throw new ConfigError(`${source} must register at least one env file.`);
  }

  const secretsRaw = isRecord(raw.secrets) ? raw.secrets : {};
  const keySource = secretsRaw.keySource;
  const secrets: SecretsConfig = {
    keySource: keySource === "keyfile" || keySource === "passphrase" ? keySource : "auto",
    keyFile: typeof secretsRaw.keyFile === "string"
      ? normalizeRelativePath(secretsRaw.keyFile, "secrets.keyFile")
      : ".openenv.key",
    kdfIterations: isPositiveInteger(secretsRaw.kdfIterations) ? secretsRaw.kdfIterations : 210_000,
  };

  const outputRaw = isRecord(raw.output) ? raw.output : {};
  const output: OutputConfig = {
    maskCharacter: typeof outputRaw.maskCharacter === "string" && outputRaw.maskCharacter.length > 0
      ? outputRaw.maskCharacter
      : "•",
    maskKeepStart: isNonNegativeInteger(outputRaw.maskKeepStart) ? outputRaw.maskKeepStart : 3,
    maskKeepEnd: isNonNegativeInteger(outputRaw.maskKeepEnd) ? outputRaw.maskKeepEnd : 4,
  };

  const defaultEnvFile = typeof raw.defaultEnvFile === "string"
    ? normalizeRelativePath(raw.defaultEnvFile, "defaultEnvFile")
    : envFiles[0].filepath;

  const config: OpenEnvConfig = {
    version: CONFIG_VERSION,
    defaultEnvFile,
    secrets,
    output,
    envFiles,
  };
  validateConfig(config, source);
  return config;
}

export function validateConfig(config: OpenEnvConfig, source: string = CONFIG_FILENAME): void {
  const seen = new Set<string>();
  for (const entry of config.envFiles) {
    if (seen.has(entry.filepath)) {
      throw new ConfigError(`${source} registers "${entry.filepath}" more than once.`);
    }
    seen.add(entry.filepath);
    if (entry.sensitive && encryptedPathFor(entry) === entry.filepath) {
      throw new ConfigError(
        `${source}: sensitive env file "${entry.filepath}" cannot also be its own encrypted path.`,
      );
    }
    if (
      entry.sensitive && entry.encryptedPath !== undefined && seen.has(entry.encryptedPath)
    ) {
      throw new ConfigError(
        `${source}: encrypted path "${entry.encryptedPath}" collides with another registered file.`,
      );
    }
  }
  if (config.defaultEnvFile && !seen.has(config.defaultEnvFile)) {
    throw new ConfigError(
      `${source}: defaultEnvFile "${config.defaultEnvFile}" is not one of the registered env files.`,
    );
  }
}

export async function loadConfigFile(path: string): Promise<OpenEnvConfig> {
  let text: string;
  try {
    text = await Deno.readTextFile(path);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) {
      throw new ConfigError(`No openenv.json found at ${path}.`, undefined, "Run `openenv init`.");
    }
    throw error;
  }
  return parseConfig(text, path);
}

export async function saveConfigFile(path: string, config: OpenEnvConfig): Promise<void> {
  await writeTextFile(path, JSON.stringify(config, null, 2) + "\n");
}

export function serializeConfig(config: OpenEnvConfig): string {
  return JSON.stringify(config, null, 2) + "\n";
}

/**
 * Resolves a user-supplied env file reference: exact filepath first, then a
 * unique basename (so `.env` or `prod` works from any subdirectory).
 */
export function resolveEnvFile(config: OpenEnvConfig, reference: string): EnvFileConfig {
  const wanted = normalizeRelativePath(reference, "env file").replace(/^\.\//, "");
  const exact = config.envFiles.find((entry) => entry.filepath === wanted);
  if (exact) return exact;

  const matches = config.envFiles.filter(
    (entry) => entry.filepath === wanted || basename(entry.filepath) === basename(wanted),
  );
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    throw new NotFoundError(
      `"${reference}" is ambiguous. Matches: ${matches.map((m) => m.filepath).join(", ")}`,
    );
  }

  throw new NotFoundError(
    `No env file named "${reference}" is registered in openenv.json.`,
    `Registered files: ${config.envFiles.map((entry) => entry.filepath).join(", ")}`,
  );
}

function normalizeEnvFile(raw: unknown, index: number, source: string): EnvFileConfig {
  if (!isRecord(raw)) {
    throw new ConfigError(`${source}: envFiles[${index}] must be an object.`);
  }
  const filepath = normalizeRelativePath(
    typeof raw.filepath === "string" ? raw.filepath : "",
    `${source}: envFiles[${index}].filepath`,
  );
  const entry: EnvFileConfig = {
    filepath,
    sensitive: raw.sensitive === true,
  };
  if (typeof raw.encryptedPath === "string" && raw.encryptedPath.trim() !== "") {
    entry.encryptedPath = normalizeRelativePath(
      raw.encryptedPath,
      `${source}: envFiles[${index}].encryptedPath`,
    );
  }
  if (typeof raw.description === "string") entry.description = raw.description;
  if (Array.isArray(raw.tags)) {
    entry.tags = raw.tags.filter((tag): tag is string => typeof tag === "string");
  }
  if (Array.isArray(raw.requiredKeys)) {
    entry.requiredKeys = raw.requiredKeys.filter((key): key is string => typeof key === "string");
  }
  return entry;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}
