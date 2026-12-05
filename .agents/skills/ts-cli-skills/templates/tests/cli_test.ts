import { assert, assertEquals, assertFalse, assertStringIncludes } from "@std/assert";
import { join } from "node:path";
import { MAIN, mustRun, withProject } from "./helpers.ts";
import { VERSION } from "../src/version.ts";

Deno.test("version matches deno.json", async () => {
  const manifest = JSON.parse(await Deno.readTextFile("deno.json"));
  assertEquals(manifest.version, VERSION);
});

Deno.test("init creates the config and refuses to clobber it", async () => {
  await withProject(async (dir, run) => {
    const config = JSON.parse(
      await Deno.readTextFile(join(dir, "{{name}}.json")),
    );
    assertEquals(config.version, 1);
    assertEquals(config.entries, {});

    const again = await run("init");
    assertEquals(again.code, 2);
    assertStringIncludes(again.stderr, "already exists");

    const forced = await mustRun(run, "init", "--force");
    assertStringIncludes(forced.stdout, "Created");
  });
});

Deno.test("set, get, list, and unset round-trip", async () => {
  await withProject(async (dir, run) => {
    const added = await mustRun(run, "set", "API_URL", "https://example.com");
    assertStringIncludes(added.stdout, "Added API_URL");
    assertFalse(added.stdout.includes("https://example.com")); // never echo the value

    assertEquals(
      (await mustRun(run, "get", "API_URL")).stdout.trim(),
      "https://example.com",
    );

    const updated = await mustRun(run, "set", "API_URL", "https://example.org");
    assertStringIncludes(updated.stdout, "Updated API_URL");

    const list = await mustRun(run, "list");
    assertStringIncludes(list.stdout, "API_URL");

    const data = JSON.parse((await mustRun(run, "list", "--json")).stdout);
    assertEquals(data.entries, { API_URL: "https://example.org" });

    const config = JSON.parse(
      await Deno.readTextFile(join(dir, "{{name}}.json")),
    );
    assertEquals(config.entries.API_URL, "https://example.org");

    await mustRun(run, "unset", "API_URL");
    assertEquals((await run("get", "API_URL")).code, 3);

    // Removing an absent key is idempotent: success, not an error.
    const twice = await mustRun(run, "unset", "API_URL");
    assertStringIncludes(twice.stdout, "was not set");
  });
});

Deno.test("missing keys and missing arguments use the documented exit codes", async () => {
  await withProject(async (_dir, run) => {
    const missingKey = await run("get", "NOPE");
    assertEquals(missingKey.code, 3);
    assertStringIncludes(missingKey.stderr, "is not set");

    const missingArg = await run("get");
    assertEquals(missingArg.code, 1);
    assertStringIncludes(missingArg.stderr, "Missing required argument");

    const missingValue = await run("set", "KEY");
    assertEquals(missingValue.code, 1);
    assertStringIncludes(missingValue.stderr, "Missing the value");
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

Deno.test("help and version work without a project", async () => {
  const dir = await Deno.makeTempDir({ prefix: "{{name}}-help-" });
  try {
    const { makeRunner } = await import("./helpers.ts");
    const run = makeRunner(dir);

    const help = await mustRun(run, "help");
    assertStringIncludes(help.stdout, VERSION);
    assertStringIncludes(help.stdout, "init");

    const commandHelp = await mustRun(run, "help", "set");
    assertStringIncludes(commandHelp.stdout, "--stdin");

    assertEquals(
      (await mustRun(run, "--version")).stdout.trim(),
      `{{name}} ${VERSION}`,
    );

    const noProject = await run("list");
    assertEquals(noProject.code, 2);
    assertStringIncludes(noProject.stderr, "No {{name}}.json");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("commands discover the config from a nested directory", async () => {
  await withProject(async (dir, run) => {
    await mustRun(run, "set", "NESTED", "yes");
    await Deno.mkdir(join(dir, "packages/app"), { recursive: true });
    const { makeRunner } = await import("./helpers.ts");
    const nested = makeRunner(join(dir, "packages/app"));
    assertEquals((await mustRun(nested, "get", "NESTED")).stdout.trim(), "yes");
  });
});

Deno.test("set reads a value from stdin without echoing it", async () => {
  await withProject(async (dir, run) => {
    const child = new Deno.Command(Deno.execPath(), {
      args: ["run", "-A", MAIN, "set", "API_TOKEN", "--stdin"],
      cwd: dir,
      stdin: "piped",
      stdout: "piped",
      stderr: "piped",
    }).spawn();

    const writer = child.stdin.getWriter();
    await writer.write(new TextEncoder().encode("tok-123\n"));
    await writer.close();

    const output = await child.output();
    const stdout = new TextDecoder().decode(output.stdout);
    assertEquals(output.code, 0);
    assertFalse(stdout.includes("tok-123"));

    const value = JSON.parse(
      (await mustRun(run, "get", "API_TOKEN", "--json")).stdout,
    );
    assertEquals(value.value, "tok-123");
  });
});

Deno.test("--root points at a project from outside it", async () => {
  await withProject(async (dir) => {
    const outside = await Deno.makeTempDir({ prefix: "{{name}}-outside-" });
    try {
      const { makeRunner } = await import("./helpers.ts");
      const run = makeRunner(outside);
      await mustRun(run, "--root", dir, "set", "ROOT_KEY", "value");
      assertEquals(
        (await mustRun(run, "--root", dir, "get", "ROOT_KEY")).stdout.trim(),
        "value",
      );
      assert((await run("get", "ROOT_KEY")).code === 2);
    } finally {
      await Deno.remove(outside, { recursive: true });
    }
  });
});
