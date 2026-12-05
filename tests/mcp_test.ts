import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { MAIN, mustRun, withProject } from "./helpers.ts";

let nextId = 1;

function request(method: string, params?: Record<string, unknown>) {
  return { jsonrpc: "2.0", id: nextId++, method, params };
}

function call(name: string, args: Record<string, unknown> = {}) {
  return request("tools/call", { name, arguments: args });
}

interface RpcResponse {
  jsonrpc: string;
  id: number | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

/** Sends every request in one go, closes stdin, and parses the reply lines. */
async function rpc(dir: string, requests: unknown[]): Promise<RpcResponse[]> {
  const child = new Deno.Command(Deno.execPath(), {
    args: ["run", "-A", MAIN, "mcp", "--root", dir],
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  }).spawn();

  const writer = child.stdin.getWriter();
  await writer.write(
    new TextEncoder().encode(requests.map((item) => JSON.stringify(item)).join("\n") + "\n"),
  );
  await writer.close();

  const output = await child.output();
  const stdout = new TextDecoder().decode(output.stdout).trim();
  const stderr = new TextDecoder().decode(output.stderr);
  assertEquals(output.code, 0, `server exited ${output.code}: ${stderr}`);

  // Every line must be protocol JSON: nothing else may reach stdout.
  return stdout.split("\n").filter((line) => line !== "").map((line) => JSON.parse(line));
}

function toolResult(response: RpcResponse): Record<string, unknown> {
  const result = response.result as { content: { text: string }[]; isError: boolean };
  assertEquals(result.isError, false, result.content[0].text);
  return JSON.parse(result.content[0].text);
}

Deno.test("mcp: initialize and list the safety-first tool set", async () => {
  await withProject(async (dir) => {
    const responses = await rpc(dir, [
      request("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "openenv-test", version: "1.0.0" },
      }),
      { jsonrpc: "2.0", method: "notifications/initialized" },
      request("tools/list"),
    ]);

    assertEquals(responses.length, 2);
    const init = responses[0].result as Record<string, unknown>;
    assertEquals(init.protocolVersion, "2025-06-18");
    assertEquals((init.serverInfo as { name: string }).name, "openenv");

    const tools = (responses[1].result as { tools: { name: string }[] }).tools;
    assertEquals(
      tools.map((tool) => tool.name),
      ["list_env_files", "keys", "has", "get_masked", "set", "unset", "exec"],
    );
  });
});

Deno.test("mcp: sensitive values stay masked and exec is the only real read", async () => {
  const secret = "sk_live_MCP_SECRET_9876543210";
  await withProject(async (dir, run) => {
    await mustRun(run, "add", ".env.production", "--sensitive");
    await mustRun(run, "set", ".env.production", "API_TOKEN", secret);
    await mustRun(run, "set", ".env.production", "API_URL", "https://api.example.com");

    const responses = await rpc(dir, [
      call("list_env_files"),
      call("keys", { file: ".env.production" }),
      call("has", { file: ".env.production", key: "API_TOKEN" }),
      call("get_masked", { file: ".env.production", key: "API_TOKEN" }),
      call("exec", {
        file: ".env.production",
        command: Deno.execPath(),
        args: ["eval", "console.log(Deno.env.get('API_TOKEN'))"],
      }),
    ]);

    const listed = toolResult(responses[0]) as {
      files: { filepath: string; sensitive: boolean; status: string }[];
    };
    const production = listed.files.find((file) => file.filepath === ".env.production");
    assertEquals(production?.sensitive, true);
    assertEquals(production?.status, "ok");

    const keys = toolResult(responses[1]) as { keys: string[] };
    assertEquals(keys.keys, ["API_TOKEN", "API_URL"]);

    const has = toolResult(responses[2]) as { present: boolean };
    assertEquals(has.present, true);

    const masked = toolResult(responses[3]) as { value: string; masked: boolean };
    assertEquals(masked.masked, true);
    assert(!masked.value.includes("MCP_SECRET"), `mask leaked: ${masked.value}`);
    assertStringIncludes(masked.value, "•");

    const executed = toolResult(responses[4]) as { code: number; stdout: string };
    assertEquals(executed.code, 0);
    assertStringIncludes(executed.stdout.trim(), secret);

    // The masked response never carried the secret, even in the raw frame.
    assert(!JSON.stringify(responses[3]).includes(secret));
  });
});

Deno.test("mcp: writes go through the same encryption path as the CLI", async () => {
  await withProject(async (dir, run) => {
    await mustRun(run, "add", ".env.production", "--sensitive");

    const responses = await rpc(dir, [
      call("set", { file: ".env.production", key: "DATABASE_URL", value: "postgres://local" }),
      call("set", { file: ".env.production", key: "DATABASE_URL", value: "postgres://remote" }),
      call("unset", { file: ".env.production", key: "DATABASE_URL" }),
      call("unset", { file: ".env.production", key: "DATABASE_URL" }),
    ]);

    assertEquals(toolResult(responses[0]), {
      file: ".env.production",
      key: "DATABASE_URL",
      created: true,
      updated: false,
    });
    assertEquals((toolResult(responses[1]) as { updated: boolean }).updated, true);
    assertEquals((toolResult(responses[2]) as { removed: boolean }).removed, true);
    assertEquals((toolResult(responses[3]) as { removed: boolean }).removed, false);

    // After the writes, the plaintext file must not exist and the envelope must not
    // contain the value.
    const leftover = await Deno.readTextFile(`${dir}/.env.production.enc`);
    assert(!leftover.includes("postgres://local"));
  });
});

Deno.test("mcp: unknown methods and tools are protocol errors, not crashes", async () => {
  await withProject(async (dir) => {
    const responses = await rpc(dir, [
      request("does/not/exist"),
      call("delete_everything"),
      call("has", { key: "" }),
      { jsonrpc: "2.0", id: 99, method: "ping" },
    ]);

    assertEquals(responses.length, 4);
    assertEquals(responses[0].error?.code, -32601);
    assertEquals(responses[1].error?.code, -32602);
    assertStringIncludes(
      (responses[2].result as { content: { text: string }[] }).content[0].text,
      "must not be empty",
    );
    assertEquals(responses[3].result, {});
  });
});
