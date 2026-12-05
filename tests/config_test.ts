import { assertEquals, assertThrows } from "@std/assert";
import {
  encryptedPathFor,
  normalizeConfig,
  parseConfig,
  resolveEnvFile,
  validateConfig,
} from "../src/config.ts";
import { ConfigError, NotFoundError } from "../src/errors.ts";

const base = {
  version: 1,
  envFiles: [{ filepath: ".env" }, { filepath: ".env.production", sensitive: true }],
};

Deno.test("normalizes defaults", () => {
  const config = normalizeConfig(base);
  assertEquals(config.version, 1);
  assertEquals(config.defaultEnvFile, ".env");
  assertEquals(config.secrets.keySource, "auto");
  assertEquals(config.secrets.keyFile, ".openenv.key");
  assertEquals(config.envFiles[0].sensitive, false);
  assertEquals(config.envFiles[1].sensitive, true);
  assertEquals(config.output.maskKeepStart, 3);
  assertEquals(encryptedPathFor(config.envFiles[1]), ".env.production.enc");
});

Deno.test("keeps explicit secrets and output settings", () => {
  const config = normalizeConfig({
    ...base,
    secrets: { keySource: "passphrase", keyFile: "keys/master", kdfIterations: 5000 },
    output: { maskCharacter: "*", maskKeepStart: 1, maskKeepEnd: 2 },
  });
  assertEquals(config.secrets.keySource, "passphrase");
  assertEquals(config.secrets.keyFile, "keys/master");
  assertEquals(config.secrets.kdfIterations, 5000);
  assertEquals(config.output, { maskCharacter: "*", maskKeepStart: 1, maskKeepEnd: 2 });
});

Deno.test("rejects invalid JSON and unsupported versions", () => {
  assertThrows(() => parseConfig("{ nope", "openenv.json"), ConfigError);
  assertThrows(() => normalizeConfig({ version: 99, envFiles: [] }), ConfigError);
  assertThrows(() => normalizeConfig({ version: 1 }), ConfigError);
  assertThrows(() => normalizeConfig({ version: 1, envFiles: [] }), ConfigError);
});

Deno.test("rejects absolute paths and traversal", () => {
  assertThrows(
    () => normalizeConfig({ version: 1, envFiles: [{ filepath: "/etc/passwd" }] }),
    ConfigError,
  );
  assertThrows(
    () => normalizeConfig({ version: 1, envFiles: [{ filepath: "../.env" }] }),
    ConfigError,
  );
  assertThrows(
    () => normalizeConfig({ version: 1, envFiles: [{ filepath: "C:\\\\secrets\\\\.env" }] }),
    ConfigError,
  );
});

Deno.test("normalizes backslashes and leading ./", () => {
  const config = normalizeConfig({ version: 1, envFiles: [{ filepath: ".\\config\\.env" }] });
  assertEquals(config.envFiles[0].filepath, "config/.env");
});

Deno.test("rejects duplicate filepaths", () => {
  assertThrows(
    () => normalizeConfig({ version: 1, envFiles: [{ filepath: ".env" }, { filepath: ".env" }] }),
    ConfigError,
  );
});

Deno.test("rejects a defaultEnvFile that is not registered", () => {
  assertThrows(
    () => normalizeConfig({ ...base, defaultEnvFile: ".env.local" }),
    ConfigError,
  );
});

Deno.test("rejects a sensitive file whose encrypted path equals itself", () => {
  assertThrows(
    () =>
      normalizeConfig({
        version: 1,
        envFiles: [{ filepath: ".env", sensitive: true, encryptedPath: ".env" }],
      }),
    ConfigError,
  );
});

Deno.test("resolves by exact path, basename, and reports ambiguity", () => {
  const config = normalizeConfig(base);
  assertEquals(resolveEnvFile(config, ".env").filepath, ".env");
  assertEquals(resolveEnvFile(config, ".env.production").filepath, ".env.production");

  const nested = normalizeConfig({
    version: 1,
    envFiles: [{ filepath: "apps/api/.env" }, { filepath: "apps/web/.env" }],
  });
  assertThrows(() => resolveEnvFile(nested, ".env"), NotFoundError);
  assertEquals(resolveEnvFile(nested, "apps/api/.env").filepath, "apps/api/.env");
});

Deno.test("unknown reference lists the registered files", () => {
  const config = normalizeConfig(base);
  const error = assertThrows(() => resolveEnvFile(config, "nope"), NotFoundError);
  assertEquals(error.exitCode, 3);
  assertEquals(error.hint?.includes(".env.production"), true);
});

Deno.test("validateConfig accepts a well-formed config", () => {
  const config = normalizeConfig(base);
  validateConfig(config);
});

Deno.test("parseConfig surfaces the source file in errors", () => {
  const error = assertThrows(() => parseConfig("[]", "custom.json"), ConfigError);
  assertEquals(error instanceof ConfigError, true);
  assertEquals(error.message.includes("custom.json"), true);
});
