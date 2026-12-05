import { resolve } from "node:path";
import { VaultError } from "./errors.ts";
import {
  asBufferSource,
  fromBase64,
  isRecord,
  randomBytes,
  readTextIfExists,
  toBase64,
} from "./util.ts";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface Envelope {
  openenv: 1;
  alg: "AES-GCM";
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  createdAt: string;
}

export type KeySource = "auto" | "keyfile" | "passphrase";

export interface VaultOptions {
  root: string;
  keyFile: string;
  iterations: number;
  keySource: KeySource;
  /** Explicit passphrase; takes priority over environment and key file lookup. */
  passphrase?: string;
  getEnv?: (name: string) => string | undefined;
  interactive?: boolean;
  prompt?: (message: string, hidden: boolean) => Promise<string>;
}

/**
 * AES-256-GCM encryption for sensitive env files, keyed by PBKDF2 over either
 * a local key file, OPENENV_PASSPHRASE, or an interactive prompt.
 *
 * Threat model: protects secrets at rest and against anything that reads the
 * files (agents, log scrapers, accidental commits). A committed key file offers
 * no protection against an attacker who has the repository, so key files are
 * gitignored by `init`.
 */
export class Vault {
  readonly #options: VaultOptions;
  readonly #keyCache = new Map<string, CryptoKey>();
  #material?: string;

  constructor(options: VaultOptions) {
    this.#options = options;
  }

  get keyFilePath(): string {
    return resolve(this.#options.root, this.#options.keyFile);
  }

  /** True when decryption can happen without asking the user for a passphrase. */
  async hasSilentMaterial(): Promise<boolean> {
    if (this.#material) return true;
    if (this.#options.passphrase) return true;
    if (this.#getEnv("OPENENV_PASSPHRASE")) return true;
    if (this.#options.keySource === "passphrase") return false;
    return (await readTextIfExists(this.keyFilePath)) !== undefined;
  }

  async encrypt(plaintext: string): Promise<string> {
    const material = await this.#requireMaterial();
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await this.#deriveKey(material, salt, this.#options.iterations);
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: asBufferSource(iv) },
      key,
      asBufferSource(textEncoder.encode(plaintext)),
    );
    const envelope: Envelope = {
      openenv: 1,
      alg: "AES-GCM",
      kdf: "PBKDF2-SHA256",
      iterations: this.#options.iterations,
      salt: toBase64(salt),
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(ciphertext)),
      createdAt: new Date().toISOString(),
    };
    return JSON.stringify(envelope, null, 2) + "\n";
  }

  async decrypt(payload: string): Promise<string> {
    const envelope = parseEnvelope(payload);
    const candidates = await this.#candidates();
    let sawCandidate = false;
    for (const material of candidates) {
      sawCandidate = true;
      try {
        const key = await this.#deriveKey(
          material,
          fromBase64(envelope.salt),
          envelope.iterations,
        );
        const plaintext = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: asBufferSource(fromBase64(envelope.iv)) },
          key,
          asBufferSource(fromBase64(envelope.ciphertext)),
        );
        this.#material = material;
        return textDecoder.decode(plaintext);
      } catch {
        // Auth tag mismatch means this candidate is wrong; try the next one.
      }
    }
    if (!sawCandidate) {
      throw new VaultError("No key material available to decrypt this env file.");
    }
    throw new VaultError(
      "Could not decrypt the env file. The passphrase or key file does not match.",
      "Check OPENENV_PASSPHRASE and secrets.keyFile in openenv.json.",
    );
  }

  static isEnvelope(text: string): boolean {
    try {
      const parsed: unknown = JSON.parse(text);
      return (
        isRecord(parsed) &&
        parsed.openenv === 1 &&
        typeof parsed.salt === "string" &&
        typeof parsed.iv === "string" &&
        typeof parsed.ciphertext === "string"
      );
    } catch {
      return false;
    }
  }

  #getEnv(name: string): string | undefined {
    if (this.#options.getEnv) return this.#options.getEnv(name);
    return Deno.env.get(name);
  }

  async #candidates(): Promise<string[]> {
    const candidates: string[] = [];
    const push = (value: string | undefined) => {
      const trimmed = value?.trim();
      if (trimmed && !candidates.includes(trimmed)) candidates.push(trimmed);
    };

    if (this.#material) push(this.#material);
    if (this.#options.keySource !== "keyfile") push(this.#options.passphrase);
    if (this.#options.keySource !== "keyfile") push(this.#getEnv("OPENENV_PASSPHRASE"));
    if (this.#options.keySource !== "passphrase") {
      push(await readTextIfExists(this.keyFilePath));
    }

    if (candidates.length === 0 && this.#options.interactive) {
      const prompt = this.#options.prompt ?? promptSecret;
      push(await prompt("openenv passphrase: ", true));
    }

    if (candidates.length === 0) {
      throw new VaultError(
        "No key material available for encrypted env files.",
        `Set OPENENV_PASSPHRASE, create ${this.#options.keyFile} (openenv init), or run interactively.`,
      );
    }
    return candidates;
  }

  async #requireMaterial(): Promise<string> {
    const candidates = await this.#candidates();
    if (candidates.length === 0) throw new VaultError("No key material available.");
    this.#material = candidates[0];
    return this.#material;
  }

  async #deriveKey(
    material: string,
    salt: Uint8Array,
    iterations: number,
  ): Promise<CryptoKey> {
    const cacheKey = `${material}\u0000${toBase64(salt)}\u0000${iterations}`;
    const cached = this.#keyCache.get(cacheKey);
    if (cached) return cached;
    const baseKey = await crypto.subtle.importKey(
      "raw",
      asBufferSource(textEncoder.encode(material)),
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    const key = await crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: asBufferSource(salt),
        iterations,
        hash: "SHA-256",
      },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    if (this.#keyCache.size > 16) this.#keyCache.clear();
    this.#keyCache.set(cacheKey, key);
    return key;
  }
}

export function newKeyMaterial(): string {
  return toBase64(randomBytes(32));
}

function parseEnvelope(payload: string): Envelope {
  if (!Vault.isEnvelope(payload)) {
    throw new VaultError(
      "Encrypted env file is malformed. It should be an openenv AES-GCM envelope.",
      "Re-create it with `openenv set <file> <key> --stdin` or restore it from version control.",
    );
  }
  const parsed = JSON.parse(payload) as Envelope;
  if (typeof parsed.iterations !== "number" || parsed.iterations <= 0) {
    throw new VaultError("Encrypted env file is missing its PBKDF2 iteration count.");
  }
  return parsed;
}

/** Reads a secret from the terminal without echoing it. */
export async function promptSecret(
  message = "openenv passphrase: ",
  _hidden = true,
): Promise<string> {
  if (!Deno.stdin.isTerminal()) {
    throw new VaultError(
      "Cannot prompt for a passphrase in a non-interactive session.",
      "Set OPENENV_PASSPHRASE or create a key file with `openenv init`.",
    );
  }
  await Deno.stderr.write(textEncoder.encode(message));
  Deno.stdin.setRaw(true);
  const characters: string[] = [];
  const buffer = new Uint8Array(256);
  try {
    while (true) {
      const read = await Deno.stdin.read(buffer);
      if (read === null) break;
      for (const byte of buffer.subarray(0, read)) {
        if (byte === 3) throw new VaultError("Aborted.");
        if (byte === 13 || byte === 10) {
          await Deno.stderr.write(textEncoder.encode("\n"));
          return characters.join("");
        }
        if (byte === 127 || byte === 8) {
          characters.pop();
          continue;
        }
        if (byte >= 32) characters.push(String.fromCharCode(byte));
      }
    }
  } finally {
    Deno.stdin.setRaw(false);
  }
  await Deno.stderr.write(textEncoder.encode("\n"));
  return characters.join("");
}
