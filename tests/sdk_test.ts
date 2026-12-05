import { assertEquals, assertFalse } from "@std/assert";
import { OpenEnv } from "../src/sdk.ts";
import { makeRunner, mustRun, withProject } from "./helpers.ts";

Deno.test("SDK loads, reads, and masks values", async () => {
  await withProject(async (dir) => {
    const run = makeRunner(dir);
    await mustRun(run, "set", ".env", "APP_NAME", "demo");
    await mustRun(run, "add", ".env.secrets", "--sensitive");
    await mustRun(run, "set", ".env.secrets", "STRIPE_KEY", "sk_live_1234567890");

    const env = await OpenEnv.load({ cwd: dir });
    assertEquals(env.root, dir);
    assertEquals(env.config.defaultEnvFile, ".env");
    assertEquals(env.files().length, 2);

    assertEquals(await env.get(".env", "APP_NAME"), "demo");
    assertEquals(await env.keys(".env"), ["APP_NAME"]);
    assertEquals(await env.all(".env"), { APP_NAME: "demo" });
    assertEquals(await env.has(".env", "APP_NAME"), true);
    assertEquals(await env.has(".env", "NOPE"), false);
    assertEquals(await env.get(".env", "NOPE"), undefined);

    const masked = await env.getMasked(".env.secrets", "STRIPE_KEY");
    assertFalse(masked?.includes("sk_live"));
    assertEquals(await env.get(".env.secrets", "STRIPE_KEY"), "sk_live_1234567890");
    assertEquals(await env.getMasked(".env", "APP_NAME"), "demo");

    const allMasked = await env.allMasked(".env.secrets");
    assertFalse(allMasked.STRIPE_KEY.includes("sk_live"));

    const infos = await env.inspect();
    const secretInfo = infos.find((info) => info.filepath === ".env.secrets");
    assertEquals(secretInfo?.sensitive, true);
    assertEquals(secretInfo?.keys, 1);
  });
});

Deno.test("SDK writes and deletes values in plaintext and encrypted files", async () => {
  await withProject(async (dir) => {
    const run = makeRunner(dir);
    await mustRun(run, "add", ".env.prod", "--sensitive");

    const env = await OpenEnv.load({ cwd: dir });
    await env.set(".env.prod", "DATABASE_URL", "postgres://example");
    await env.set(".env.prod", "DATABASE_URL", "postgres://updated");
    assertEquals(await env.get(".env.prod", "DATABASE_URL"), "postgres://updated");

    assertEquals(await env.unset(".env.prod", "DATABASE_URL"), true);
    assertEquals(await env.unset(".env.prod", "DATABASE_URL"), false);
    assertEquals(await env.keys(".env.prod"), []);

    await env.set(undefined, "DEFAULT_KEY", "value");
    assertEquals(await env.get(undefined, "DEFAULT_KEY"), "value");
  });
});

Deno.test("SDK apply injects into Deno.env with override and prefix options", async () => {
  await withProject(async (dir) => {
    const run = makeRunner(dir);
    await mustRun(run, "set", ".env", "OPENENV_SDK_ALPHA", "one");
    await mustRun(run, "set", ".env", "OPENENV_SDK_BETA", "two");

    try {
      const env = await OpenEnv.load({ cwd: dir });
      const applied = await env.apply(".env");
      assertEquals(applied.sort(), ["OPENENV_SDK_ALPHA", "OPENENV_SDK_BETA"]);
      assertEquals(Deno.env.get("OPENENV_SDK_ALPHA"), "one");

      Deno.env.delete("OPENENV_SDK_BETA");
      Deno.env.set("OPENENV_SDK_ALPHA", "preset");
      const kept = await env.apply(".env", { override: false });
      assertEquals(kept, ["OPENENV_SDK_BETA"]);
      assertEquals(Deno.env.get("OPENENV_SDK_ALPHA"), "preset");

      const prefixed = await env.apply(".env", {
        prefix: "OPENENV_SDK_PRE_",
        only: ["OPENENV_SDK_ALPHA"],
      });
      assertEquals(prefixed, ["OPENENV_SDK_PRE_OPENENV_SDK_ALPHA"]);
      assertEquals(Deno.env.get("OPENENV_SDK_PRE_OPENENV_SDK_ALPHA"), "one");
    } finally {
      for (
        const key of ["OPENENV_SDK_ALPHA", "OPENENV_SDK_BETA", "OPENENV_SDK_PRE_OPENENV_SDK_ALPHA"]
      ) {
        Deno.env.delete(key);
      }
    }
  });
});

Deno.test("SDK exec injects values into a child process", async () => {
  await withProject(async (dir) => {
    const run = makeRunner(dir);
    await mustRun(run, "set", ".env", "OPENENV_SDK_CHILD", "injected");

    const env = await OpenEnv.load({ cwd: dir });
    const code = await env.exec(
      ".env",
      Deno.execPath(),
      ["eval", "Deno.exit(Deno.env.get('OPENENV_SDK_CHILD') === 'injected' ? 0 : 3)"],
      { cleanEnv: true },
    );
    assertEquals(code, 0);
  });
});

Deno.test("SDK summary output never includes values", async () => {
  await withProject(async (dir) => {
    const run = makeRunner(dir);
    await mustRun(run, "add", ".env.prod", "--sensitive");
    await mustRun(run, "set", ".env.prod", "SECRET", "do-not-print-me");

    const env = await OpenEnv.load({ cwd: dir });
    const summary = JSON.stringify(env.toJSON());
    assertFalse(summary.includes("do-not-print-me"));
    assertEquals(summary.includes(".env.prod"), true);

    const custom = `${env}`;
    assertFalse(custom.includes("do-not-print-me"));
  });
});
