import { maskValue } from "../mask.ts";
import type { Project } from "../project.ts";
import { VERSION } from "../version.ts";

/**
 * A small Model Context Protocol server over stdio (JSON-RPC 2.0, one message
 * per line). Tools are thin wrappers over `Project`, which is the same core the
 * CLI commands and the SDK use, so nothing about the safety rules changes:
 * values are masked by default and `exec` is the only way to hand a real value
 * to a program.
 */

const PROTOCOL_VERSION = "2025-06-18";
const MAX_OUTPUT_CHARS = 100_000;
const encoder = new TextEncoder();

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

class ToolInputError extends Error {}

interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  destructive?: boolean;
  run(args: Record<string, unknown>): Promise<unknown>;
}

export interface ServeOptions {
  project: Project;
  /** Defaults to stdin. */
  input?: AsyncIterable<string>;
  /** Receives complete JSON-RPC lines, newline included. Defaults to stdout. */
  output?: (text: string) => void;
}

export async function serveMcp(options: ServeOptions): Promise<void> {
  const output = options.output ??
    ((text: string) => {
      Deno.stdout.writeSync(encoder.encode(text));
    });
  const input = options.input ?? readLines(Deno.stdin.readable);
  const tools = createTools(options.project);

  for await (const line of input) {
    const trimmed = line.trim();
    if (trimmed === "") continue;

    let request: JsonRpcRequest;
    try {
      request = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      output(line_({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }));
      continue;
    }

    const response = await dispatch(tools, request);
    if (response) output(line_(response));
  }
}

function line_(payload: unknown): string {
  return JSON.stringify(payload) + "\n";
}

async function dispatch(
  tools: McpTool[],
  request: JsonRpcRequest,
): Promise<Record<string, unknown> | undefined> {
  const id = request.id ?? null;
  const isNotification = request.id === undefined;
  const method = request.method ?? "";

  if (isNotification) {
    // notifications/initialized and friends need no reply.
    return undefined;
  }

  try {
    switch (method) {
      case "initialize": {
        const requested = request.params?.protocolVersion;
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: typeof requested === "string" ? requested : PROTOCOL_VERSION,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "openenv", version: VERSION },
            instructions: "Use list_env_files, keys, has, and get_masked to inspect env files. " +
              "Values from sensitive files are always masked; run programs with exec instead of " +
              "trying to read secrets.",
          },
        };
      }
      case "ping":
        return { jsonrpc: "2.0", id, result: {} };
      case "tools/list":
        return {
          jsonrpc: "2.0",
          id,
          result: {
            tools: tools.map((tool) => ({
              name: tool.name,
              title: tool.title,
              description: tool.description,
              inputSchema: tool.inputSchema,
              annotations: {
                readOnlyHint: tool.readOnly,
                destructiveHint: tool.destructive ?? false,
                openWorldHint: false,
              },
            })),
          },
        };
      case "tools/call": {
        const name = request.params?.name;
        if (typeof name !== "string") {
          throw new ToolInputError("tools/call requires a tool name.");
        }
        const tool = tools.find((candidate) => candidate.name === name);
        if (!tool) {
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32602, message: `Unknown tool "${name}".` },
          };
        }
        const args = isRecord(request.params?.arguments)
          ? request.params?.arguments as Record<string, unknown>
          : {};
        try {
          const value = await tool.run(args);
          return {
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
              structuredContent: isRecord(value) ? value : { value },
              isError: false,
            },
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return {
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: message }],
              isError: true,
            },
          };
        }
      }
      default:
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Method not found: ${method}` } as JsonRpcError,
        };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: error instanceof ToolInputError ? -32602 : -32603,
        message,
      },
    };
  }
}

function createTools(project: Project): McpTool[] {
  return [
    {
      name: "list_env_files",
      title: "List env files",
      description:
        "Registered env files with sensitivity, on-disk status, key count, tags, and any missing required keys.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      readOnly: true,
      async run() {
        const config = await project.config();
        const files = [];
        for (const entry of config.envFiles) {
          files.push(await project.describe(entry));
        }
        return { root: project.root, defaultEnvFile: config.defaultEnvFile, files };
      },
    },
    {
      name: "keys",
      title: "List variable names",
      description: "Variable names in an env file. Never returns values.",
      inputSchema: objectSchema({ file: fileSchema() }),
      readOnly: true,
      async run(args) {
        const entry = await project.file(optionalString(args, "file"));
        const document = await project.read(entry);
        return { file: entry.filepath, sensitive: entry.sensitive, keys: document.keys() };
      },
    },
    {
      name: "has",
      title: "Check for a variable",
      description: "Whether an env file contains a key. Safe to call for any file.",
      inputSchema: objectSchema({ file: fileSchema(), key: keySchema() }, ["key"]),
      readOnly: true,
      async run(args) {
        const entry = await project.file(optionalString(args, "file"));
        const key = requireString(args, "key");
        const document = await project.read(entry);
        return { file: entry.filepath, key, present: document.has(key) };
      },
    },
    {
      name: "get_masked",
      title: "Read a masked value",
      description:
        "A value from an env file, masked when the file is sensitive. There is no unmasked read tool; use exec.",
      inputSchema: objectSchema({ file: fileSchema(), key: keySchema() }, ["key"]),
      readOnly: true,
      async run(args) {
        const entry = await project.file(optionalString(args, "file"));
        const key = requireString(args, "key");
        const document = await project.read(entry);
        const value = document.get(key);
        if (value === undefined) {
          return { file: entry.filepath, key, present: false, value: null };
        }
        const shown = entry.sensitive ? maskValue(value, await project.maskOptions()) : value;
        return {
          file: entry.filepath,
          key,
          present: true,
          sensitive: entry.sensitive,
          masked: entry.sensitive,
          value: shown,
        };
      },
    },
    {
      name: "set",
      title: "Set a variable",
      description: "Create or update one key. Writes through the same encryption path as the CLI.",
      inputSchema: objectSchema(
        {
          file: fileSchema(),
          key: keySchema(),
          value: { type: "string", description: "Value to store." },
        },
        ["key", "value"],
      ),
      readOnly: false,
      async run(args) {
        const entry = await project.file(optionalString(args, "file"));
        const key = requireString(args, "key");
        const value = requireString(args, "value", true);
        const document = await project.read(entry);
        const existed = document.has(key);
        document.set(key, value);
        await project.write(entry, document);
        return { file: entry.filepath, key, created: !existed, updated: existed };
      },
    },
    {
      name: "unset",
      title: "Remove a variable",
      description: "Delete one key from an env file.",
      inputSchema: objectSchema({ file: fileSchema(), key: keySchema() }, ["key"]),
      readOnly: false,
      destructive: true,
      async run(args) {
        const entry = await project.file(optionalString(args, "file"));
        const key = requireString(args, "key");
        const document = await project.read(entry);
        const removed = document.delete(key);
        if (removed) await project.write(entry, document);
        return { file: entry.filepath, key, removed };
      },
    },
    {
      name: "exec",
      title: "Run a command with env loaded",
      description:
        "Run a program with the env file in its environment and return its captured output. The only way real secrets leave the vault.",
      inputSchema: objectSchema(
        {
          file: fileSchema(),
          command: { type: "string", description: 'Program to run, e.g. "npm".' },
          args: { type: "array", items: { type: "string" }, description: "Program arguments." },
          cwd: { type: "string", description: "Working directory for the child process." },
        },
        ["command"],
      ),
      readOnly: false,
      async run(args) {
        const entry = await project.file(optionalString(args, "file"));
        const command = requireString(args, "command");
        const commandArgs = optionalStringArray(args, "args");
        const cwd = optionalString(args, "cwd");

        const document = await project.read(entry);
        const child = new Deno.Command(command, {
          args: commandArgs,
          env: { ...Deno.env.toObject(), ...document.toRecord() },
          cwd,
          stdin: "null",
          stdout: "piped",
          stderr: "piped",
        });
        const output = await child.output();
        return {
          file: entry.filepath,
          command: [command, ...commandArgs],
          code: output.code,
          stdout: truncate(new TextDecoder().decode(output.stdout)),
          stderr: truncate(new TextDecoder().decode(output.stderr)),
        };
      },
    },
  ];
}

function truncate(text: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_OUTPUT_CHARS)}\n… output truncated by openenv`;
}

function objectSchema(
  properties: Record<string, unknown>,
  required: string[] = [],
): Record<string, unknown> {
  return { type: "object", properties, required, additionalProperties: false };
}

function fileSchema(): Record<string, unknown> {
  return {
    type: "string",
    description: "Registered env file path. Defaults to the config's defaultEnvFile.",
  };
}

function keySchema(): Record<string, unknown> {
  return { type: "string", description: "Environment variable name, e.g. DATABASE_URL." };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(
  args: Record<string, unknown>,
  name: string,
  allowEmpty = false,
): string {
  const value = args[name];
  if (value === undefined || value === null) {
    throw new ToolInputError(`Missing required argument "${name}".`);
  }
  if (typeof value !== "string") {
    throw new ToolInputError(`Argument "${name}" must be a string.`);
  }
  if (!allowEmpty && value === "") {
    throw new ToolInputError(`Argument "${name}" must not be empty.`);
  }
  return value;
}

function optionalString(args: Record<string, unknown>, name: string): string | undefined {
  const value = args[name];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new ToolInputError(`Argument "${name}" must be a string.`);
  }
  return value;
}

function optionalStringArray(args: Record<string, unknown>, name: string): string[] {
  const value = args[name];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new ToolInputError(`Argument "${name}" must be an array of strings.`);
  }
  return value as string[];
}

async function* readLines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    let index = buffer.indexOf("\n");
    while (index >= 0) {
      yield buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf("\n");
    }
  }
  buffer += decoder.decode();
  if (buffer !== "") yield buffer;
}
