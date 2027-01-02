import { assert, assertEquals, assertFalse, assertStringIncludes } from "@std/assert";
import { join } from "node:path";
import { MAIN, mustRun, withProject } from "./helpers.ts";

async function exists(path: string): Promise<boolean> {
  try {
    await Deno.stat(path);
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}

Deno.test("init creates the config, env file, key file, and gitignore entry", async () => {
  await withProject(async (dir) => {
    const config = JSON.parse(await Deno.readTextFile(join(dir, "openenv.json")));
    assertEquals(config.version, 1);
    assertEquals(config.defaultEnvFile, ".env");
    assertEquals(config.secrets.kdfIterations, 1000);
    assertEquals(config.envFiles, [{ filepath: ".env", sensitive: false }]);
    assertEquals(await Deno.readTextFile(join(dir, ".env")), "");
    const key = (await Deno.readTextFile(join(dir, ".openenv.key"))).trim();
    assert(key.length >= 40);
    assertStringIncludes(await Deno.readTextFile(join(dir, ".gitignore")), ".openenv.key");
  });
});

Deno.test("init refuses to clobber an existing config unless --force is passed", async () => {
  await withProject(async (dir, run) => {
    const second = await run("init", "--iterations", "1000");
    assertEquals(second.code, 2);
    assertStringIncludes(second.stderr, "already exists");

    const forced = await run(
      "init",
      "--force",
      "--iterations",
      "1000",
      "--sensitive",
      ".env.secret",
    );
    assertEquals(forced.code, 0);
    const config = JSON.parse(await Deno.readTextFile(join(dir, "openenv.json")));
    assertEquals(config.envFiles.map((entry: { filepath: string }) => entry.filepath), [
      ".env.secret",
    ]);
  });
});

Deno.test("init can register sensitive files and skips the key file with --passphrase", async () => {
  await withProject(async (dir, run) => {
    await mustRun(
      run,
      "init",
      "--force",
      "--iterations",
      "1000",
      "--passphrase",
      "--sensitive",
      ".env.production",
    );
    assertFalse(await exists(join(dir, ".openenv.key")));
    const config = JSON.parse(await Deno.readTextFile(join(dir, "openenv.json")));
    assertEquals(config.secrets.keySource, "passphrase");
    assertEquals(config.envFiles[0].sensitive, true);
  }, { init: false });
});

Deno.test("plaintext CRUD works end to end", async () => {
  await withProject(async (_dir, run) => {
    const added = await mustRun(run, "set", ".env", "API_URL", "https://example.com");
    assertStringIncludes(added.stdout, "Added API_URL");
    await mustRun(run, "set", ".env", "TOKEN", "abc123");

    assertEquals(
      (await mustRun(run, "get", ".env", "API_URL")).stdout.trim(),
      "https://example.com",
    );
    assertEquals((await mustRun(run, "keys", ".env")).stdout.trim().split("\n"), [
      "API_URL",
      "TOKEN",
    ]);
    assertEquals((await mustRun(run, "has", ".env", "TOKEN")).code, 0);

    const updated = await mustRun(run, "set", ".env", "TOKEN", "def456");
    assertStringIncludes(updated.stdout, "Updated TOKEN");
    assertEquals((await mustRun(run, "get", ".env", "TOKEN")).stdout.trim(), "def456");

    const missingKey = await run("get", ".env", "NOPE");
    assertEquals(missingKey.code, 3);
    assertStringIncludes(missingKey.stderr, "not set");

    const missingHas = await run("has", ".env", "NOPE");
    assertEquals(missingHas.code, 3);

    await mustRun(run, "unset", ".env", "TOKEN");
    assertEquals((await run("has", ".env", "TOKEN")).code, 3);
    const again = await mustRun(run, "unset", ".env", "TOKEN");
    assertEquals(again.code, 0);
  });
});

Deno.test("set reads from stdin and never echoes the value", async () => {
  await withProject(async (dir, run) => {
    const result = await run("set", ".env", "API_TOKEN", "--stdin");
    // No stdin is attached in tests, so the value is empty.
    assertEquals(result.code, 0);
    assertEquals(await Deno.readTextFile(join(dir, ".env")), 'API_TOKEN=""\n');
    assertFalse(result.stdout.includes('API_TOKEN=""'));
  });
});

Deno.test("set rejects invalid key names", async () => {
  await withProject(async (_dir, run) => {
    const result = await run("set", ".env", "bad-key", "value");
    assertEquals(result.code, 1);
    assertStringIncludes(result.stderr, "Invalid environment variable name");
  });
});

Deno.test("commands fall back to the default env file", async () => {
  await withProject(async (_dir, run) => {
    await mustRun(run, "set", ".env", "HOME_URL", "http://localhost");
    assertEquals((await mustRun(run, "keys", "--json")).stdout.includes("HOME_URL"), true);
    const emptyRef = await run("get", "", "HOME_URL");
    assertEquals(emptyRef.code, 1);
    const missingArgs = await run("get", "--json");
    assertEquals(missingArgs.code, 1);
  });
});

Deno.test("sensitive files are encrypted, masked, and gated behind --reveal", async () => {
  await withProject(async (dir, run) => {
    await mustRun(run, "add", ".env.production", "--sensitive", "--tag", "prod");
    await mustRun(run, "set", ".env.production", "DB_PASSWORD", "hunter2-prod");

    const masked = await mustRun(run, "get", ".env.production", "DB_PASSWORD");
    assertFalse(masked.stdout.includes("hunter2"));
    assert(masked.stdout.trim().length > 0);
    assertStringIncludes(masked.stderr, "masked");

    const revealed = await mustRun(run, "get", ".env.production", "DB_PASSWORD", "--reveal");
    assertEquals(revealed.stdout.trim(), "hunter2-prod");

    const refused = await run("source", ".env.production");
    assertEquals(refused.code, 1);
    assertStringIncludes(refused.stderr, "Refusing");

    const sourced = await mustRun(run, "source", ".env.production", "--reveal");
    assertStringIncludes(sourced.stdout, "export DB_PASSWORD='hunter2-prod'");

    const envelope = await Deno.readTextFile(join(dir, ".env.production.enc"));
    assertStringIncludes(envelope, '"alg": "AES-GCM"');
    assertFalse(envelope.includes("hunter2"));
    assertFalse(await exists(join(dir, ".env.production")));

    const list = JSON.parse((await mustRun(run, "list", "--json")).stdout);
    const entry = list.envFiles.find((item: { filepath: string }) =>
      item.filepath === ".env.production"
    );
    assertEquals(entry.sensitive, true);
    assertEquals(entry.keys, 1);
    assertEquals(entry.status, "ok");
  });
});

Deno.test("add --sensitive encrypts existing plaintext contents", async () => {
  await withProject(async (dir, run) => {
    await Deno.writeTextFile(join(dir, ".env.staging"), "STAGING_TOKEN=abc\nOTHER=2\n");
    await mustRun(run, "add", ".env.staging", "--sensitive");

    assertFalse(await exists(join(dir, ".env.staging")));
    assertEquals(
      (await mustRun(run, "get", ".env.staging", "STAGING_TOKEN", "--reveal")).stdout.trim(),
      "abc",
    );
    assertEquals((await mustRun(run, "keys", ".env.staging")).stdout.trim().split("\n"), [
      "STAGING_TOKEN",
      "OTHER",
    ]);
  });
});

Deno.test("encrypt migrates a registered plaintext file and removes the original", async () => {
  await withProject(async (dir, run) => {
    await Deno.writeTextFile(join(dir, ".env.secret"), "A=1\nB=2\n");
    await mustRun(run, "add", ".env.secret");
    const result = await mustRun(run, "encrypt", ".env.secret");
    assertStringIncludes(result.stdout, "Encrypted .env.secret");

    assertFalse(await exists(join(dir, ".env.secret")));
    assertEquals((await mustRun(run, "get", ".env.secret", "B", "--reveal")).stdout.trim(), "2");
    const config = JSON.parse(await Deno.readTextFile(join(dir, "openenv.json")));
    const encryptedEntry = config.envFiles.find((item: { filepath: string }) =>
      item.filepath === ".env.secret"
    );
    assertEquals(encryptedEntry.sensitive, true);

    const twice = await run("encrypt", ".env.secret");
    assertEquals(twice.code, 1);
  });
});

Deno.test("materialize writes plaintext while the envelope stays authoritative", async () => {
  await withProject(async (dir, run) => {
    await mustRun(run, "add", ".env.prod", "--sensitive");
    await mustRun(run, "set", ".env.prod", "TOKEN", "s3cret");

    const refused = await run("materialize", ".env.prod");
    assertEquals(refused.code, 1);
    assertFalse(await exists(join(dir, ".env.prod")));

    await mustRun(run, "materialize", ".env.prod", "--reveal");
    assertEquals((await Deno.readTextFile(join(dir, ".env.prod"))).trim(), "TOKEN=s3cret");

    await mustRun(run, "set", ".env.prod", "TOKEN", "rotated");
    assertFalse((await Deno.readTextFile(join(dir, ".env.prod"))).includes("rotated"));
    assertEquals(
      (await mustRun(run, "get", ".env.prod", "TOKEN", "--reveal")).stdout.trim(),
      "rotated",
    );

    const list = JSON.parse((await mustRun(run, "list", "--json")).stdout);
    const materializedEntry = list.envFiles.find((item: { filepath: string }) =>
      item.filepath === ".env.prod"
    );
    assertEquals(materializedEntry.status, "materialized");
  });
});

Deno.test("remove --delete cleans up managed files", async () => {
  await withProject(async (dir, run) => {
    await mustRun(run, "add", ".env.tmp", "--sensitive");
    await mustRun(run, "set", ".env.tmp", "A", "1");
    const result = await mustRun(run, "remove", ".env.tmp", "--delete");
    assertStringIncludes(result.stdout, "Removed .env.tmp");
    assertFalse(await exists(join(dir, ".env.tmp.enc")));
    const config = JSON.parse(await Deno.readTextFile(join(dir, "openenv.json")));
    assertEquals(config.envFiles.length, 1);
  });
});

Deno.test("exec injects values into a child process without printing them", async () => {
  await withProject(async (dir, run) => {
    await mustRun(run, "set", ".env", "API_TOKEN", "tok-123");
    const output = await new Deno.Command(Deno.execPath(), {
      args: [
        "run",
        "-A",
        MAIN,
        "exec",
        ".env",
        "--",
        Deno.execPath(),
        "eval",
        "console.log(Deno.env.get('API_TOKEN'))",
      ],
      cwd: dir,
      stdout: "piped",
      stderr: "piped",
    }).output();

    const stdout = new TextDecoder().decode(output.stdout);
    const stderr = new TextDecoder().decode(output.stderr);
    assertEquals(output.code, 0);
    assertEquals(stdout.trim(), "tok-123");
    assertFalse(stderr.includes("tok-123"));

    const exitCode = await run("exec", ".env", "--", Deno.execPath(), "eval", "Deno.exit(7)");
    assertEquals(exitCode.code, 7);

    const noCommand = await run("exec", ".env");
    assertEquals(noCommand.code, 1);
  });
});

Deno.test("wrong key material fails with the vault exit code", async () => {
  await withProject(async (dir, run) => {
    await mustRun(run, "add", ".env.prod", "--sensitive");
    await mustRun(run, "set", ".env.prod", "TOKEN", "secret");
    await Deno.writeTextFile(join(dir, ".openenv.key"), "bm90LXRoZS1yaWdodC1rZXk=");

    const result = await run("get", ".env.prod", "TOKEN", "--reveal");
    assertEquals(result.code, 4);
    assertStringIncludes(result.stderr, "Could not decrypt");
  });
});

Deno.test("missing key material fails with the vault exit code and a hint", async () => {
  await withProject(async (dir, run) => {
    await mustRun(run, "add", ".env.prod", "--sensitive");
    await mustRun(run, "set", ".env.prod", "TOKEN", "secret");
    await Deno.remove(join(dir, ".openenv.key"));

    const result = await run("list", "--json");
    assertEquals(result.code, 0);
    const data = JSON.parse(result.stdout);
    const entry = data.envFiles.find((item: { filepath: string }) => item.filepath === ".env.prod");
    assertEquals(entry.status, "locked");

    const get = await run("get", ".env.prod", "TOKEN");
    assertEquals(get.code, 4);
    assertStringIncludes(get.stderr, "No key material");
  });
});

Deno.test("discovers openenv.json from a nested directory", async () => {
  await withProject(async (dir, run) => {
    await mustRun(run, "set", ".env", "ROOT_KEY", "yes");
    await Deno.mkdir(join(dir, "packages/app"), { recursive: true });
    const nested = (await import("./helpers.ts")).makeRunner(join(dir, "packages/app"));
    assertEquals((await nested("get", ".env", "ROOT_KEY")).stdout.trim(), "yes");
  });
});

Deno.test("source supports dotenv, json, and prefix formats", async () => {
  await withProject(async (_dir, run) => {
    await mustRun(run, "set", ".env", "A", "one two");
    await mustRun(run, "set", ".env", "B", "2");
    const shell = await mustRun(run, "source", ".env");
    assertStringIncludes(shell.stdout, "export A='one two'");

    const dotenv = await mustRun(run, "source", ".env", "--format", "dotenv");
    assertEquals(dotenv.stdout.trim().split("\n"), ['A="one two"', "B=2"]);

    const json = await mustRun(run, "source", ".env", "--format", "json", "--prefix", "APP_");
    assertEquals(JSON.parse(json.stdout), { APP_A: "one two", APP_B: "2" });

    const bad = await run("source", ".env", "--format", "yaml");
    assertEquals(bad.code, 1);
  });
});

Deno.test("list, keys, and get emit machine-readable JSON", async () => {
  await withProject(async (_dir, run) => {
    await mustRun(run, "set", ".env", "ZED", "last");
    const list = JSON.parse((await mustRun(run, "list", "--json")).stdout);
    assertEquals(list.defaultEnvFile, ".env");
    assertEquals(list.envFiles.length, 1);

    const keys = JSON.parse((await mustRun(run, "keys", ".env", "--json")).stdout);
    assertEquals(keys, { file: ".env", sensitive: false, keys: ["ZED"] });

    const get = JSON.parse((await mustRun(run, "get", ".env", "ZED", "--json")).stdout);
    assertEquals(get, {
      file: ".env",
      key: "ZED",
      sensitive: false,
      revealed: true,
      value: "last",
    });
  });
});

Deno.test("unknown commands and options are rejected", async () => {
  await withProject(async (_dir, run) => {
    const unknown = await run("nope");
    assertEquals(unknown.code, 1);
    assertStringIncludes(unknown.stderr, 'unknown command "nope"');

    const badOption = await run("list", "--bogus");
    assertEquals(badOption.code, 1);
    assertStringIncludes(badOption.stderr, "Unknown option --bogus");
  });
});

Deno.test("help and version are available without a project", async () => {
  const dir = await Deno.makeTempDir({ prefix: "openenv-help-" });
  try {
    const { makeRunner } = await import("./helpers.ts");
    const run = makeRunner(dir);
    const help = await run("help");
    assertEquals(help.code, 0);
    assertStringIncludes(help.stdout, "openenv 0.3.0");
    assertStringIncludes(help.stdout, "init");

    const commandHelp = await run("help", "get");
    assertStringIncludes(commandHelp.stdout, "openenv get");
    assertStringIncludes(commandHelp.stdout, "--reveal");

    const version = await run("--version");
    assertEquals(version.stdout.trim(), "openenv 0.3.0");

    const noProject = await run("list");
    assertEquals(noProject.code, 2);
    assertStringIncludes(noProject.stderr, "No openenv.json");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("upgrade validates the version and refuses to replace a source checkout", async () => {
  const dir = await Deno.makeTempDir({ prefix: "openenv-upgrade-" });
  try {
    const { makeRunner } = await import("./helpers.ts");
    const run = makeRunner(dir);
    const commandHelp = await run("help", "upgrade");
    assertEquals(commandHelp.code, 0);
    assertStringIncludes(commandHelp.stdout, "openenv upgrade");

    const bad = await run("upgrade", "not-a-version");
    assertEquals(bad.code, 1);
    assertStringIncludes(bad.stderr, 'Invalid version "not-a-version"');

    const source = await run("upgrade", "9.9.9");
    assertEquals(source.code, 1);
    assertStringIncludes(source.stderr, "running from source");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("files can be referenced by basename from anywhere", async () => {
  await withProject(async (dir, run) => {
    await Deno.mkdir(join(dir, "config"));
    await Deno.writeTextFile(join(dir, "config/.env.api"), "K=V\n");
    await mustRun(run, "add", "config/.env.api");
    assertEquals((await mustRun(run, "get", ".env.api", "K")).stdout.trim(), "V");
  });
});
