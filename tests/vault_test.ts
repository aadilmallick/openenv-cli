import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { join } from "node:path";
import { Vault } from "../src/vault.ts";
import { newKeyMaterial } from "../src/vault.ts";

async function withKeyVault(
  fn: (vault: Vault, dir: string) => Promise<void>,
  options: {
    keyFile?: string;
    keySource?: "auto" | "keyfile" | "passphrase";
    getEnv?: (name: string) => string | undefined;
    passphrase?: string;
  } = {},
): Promise<void> {
  const dir = await Deno.makeTempDir({ prefix: "openenv-vault-" });
  try {
    await Deno.writeTextFile(join(dir, options.keyFile ?? ".openenv.key"), newKeyMaterial());
    const vault = new Vault({
      root: dir,
      keyFile: options.keyFile ?? ".openenv.key",
      iterations: 1000,
      keySource: options.keySource ?? "keyfile",
      getEnv: options.getEnv,
      passphrase: options.passphrase,
      interactive: false,
    });
    await fn(vault, dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

Deno.test("encrypts and decrypts with a key file", async () => {
  await withKeyVault(async (vault) => {
    const plaintext = "DATABASE_URL=postgres://user:pass@localhost/db\n";
    const payload = await vault.encrypt(plaintext);
    assertEquals(Vault.isEnvelope(payload), true);
    assertEquals(payload.includes("postgres"), false);
    assertEquals(await vault.decrypt(payload), plaintext);
  });
});

Deno.test("envelope records the KDF parameters and a fresh IV per write", async () => {
  await withKeyVault(async (vault) => {
    const first = JSON.parse(await vault.encrypt("A=1\n"));
    const second = JSON.parse(await vault.encrypt("A=1\n"));
    assertEquals(first.openenv, 1);
    assertEquals(first.alg, "AES-GCM");
    assertEquals(first.kdf, "PBKDF2-SHA256");
    assertEquals(first.iterations, 1000);
    assertEquals(typeof first.salt, "string");
    assertEquals(first.iv === second.iv, false);
    assertEquals(first.ciphertext === second.ciphertext, false);
  });
});

Deno.test("rejects the wrong key", async () => {
  await withKeyVault(async (vault, dir) => {
    const payload = await vault.encrypt("SECRET=1\n");
    await Deno.writeTextFile(join(dir, ".openenv.key"), newKeyMaterial());
    const fresh = new Vault({
      root: dir,
      keyFile: ".openenv.key",
      iterations: 1000,
      keySource: "keyfile",
      interactive: false,
    });
    const error = await assertRejects(() => fresh.decrypt(payload)) as Error;
    assertStringIncludes(error.message, "Could not decrypt");
  });
});

Deno.test("detects tampering via the GCM auth tag", async () => {
  await withKeyVault(async (vault) => {
    const payload = await vault.encrypt("SECRET=1\n");
    const envelope = JSON.parse(payload);
    const bytes = atob(envelope.ciphertext).split("");
    bytes[0] = bytes[0] === "A" ? "B" : "A";
    envelope.ciphertext = btoa(bytes.join(""));
    await assertRejects(() => vault.decrypt(JSON.stringify(envelope)));
  });
});

Deno.test("rejects malformed envelopes", async () => {
  await withKeyVault(async (vault) => {
    const error = await assertRejects(() => vault.decrypt("SECRET=1\n")) as Error;
    assertStringIncludes(error.message, "malformed");
  });
});

Deno.test("uses OPENENV_PASSPHRASE when configured", async () => {
  const dir = await Deno.makeTempDir({ prefix: "openenv-vault-" });
  try {
    const options = {
      root: dir,
      keyFile: ".openenv.key",
      iterations: 1000,
      keySource: "passphrase" as const,
      getEnv: (name: string) => name === "OPENENV_PASSPHRASE" ? "correct horse" : undefined,
      interactive: false,
    };
    const writer = new Vault(options);
    const payload = await writer.encrypt("TOKEN=abc\n");

    const reader = new Vault(options);
    assertEquals(await reader.decrypt(payload), "TOKEN=abc\n");

    const wrong = new Vault({ ...options, getEnv: () => "wrong passphrase" });
    await assertRejects(() => wrong.decrypt(payload));
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("auto mode falls back from a bad passphrase to the key file", async () => {
  await withKeyVault(async (vault, dir) => {
    const payload = await vault.encrypt("TOKEN=abc\n");
    const mixed = new Vault({
      root: dir,
      keyFile: ".openenv.key",
      iterations: 1000,
      keySource: "auto",
      getEnv: (name) => name === "OPENENV_PASSPHRASE" ? "not-the-right-one" : undefined,
      interactive: false,
    });
    assertEquals(await mixed.decrypt(payload), "TOKEN=abc\n");
  });
});

Deno.test("reports missing key material with a hint", async () => {
  const dir = await Deno.makeTempDir({ prefix: "openenv-vault-" });
  try {
    const vault = new Vault({
      root: dir,
      keyFile: ".openenv.key",
      iterations: 1000,
      keySource: "keyfile",
      interactive: false,
    });
    const error = await assertRejects(() => vault.encrypt("A=1\n")) as Error;
    assertStringIncludes(error.message, "No key material");
    assertEquals(await vault.hasSilentMaterial(), false);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
