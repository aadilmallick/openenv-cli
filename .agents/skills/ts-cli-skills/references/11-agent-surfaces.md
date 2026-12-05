# 11 — Agent surfaces: SKILL.md and MCP

A CLI that an agent can drive safely needs two things: a written contract, and a transport that
enforces it. They are independent — ship the skill always, the MCP server when the tool has state an
agent must read or mutate repeatedly.

## The skill file

Location: `.agents/skills/<name>/SKILL.md` (also `~/.claude/skills/...` or the client's directory).
Frontmatter `name` + `description` decide when the skill loads; make the description trigger on the
user's problem, not the command names:

```markdown
---
name: mycli
description: Read and write project configuration through mycli without printing protected values or editing files directly. Use whenever a task needs a configured secret, endpoint, or credential, or when asked to add, list, or remove configuration.
---
```

Then, in this order:

1. **Golden rules** — 4–6 imperatives. "Never read the files directly", "never pass `--reveal`",
   "never pass a value as an argument", "use `exec` to consume a value".
2. **Discover** — the read-only commands with `--json`, and what each status means.
3. **Check without revealing** — `has`/`keys`, exit codes.
4. **Consume** — the one safe path (`exec`), shown with real syntax.
5. **Write** — stdin piping, never positional secrets.
6. **Lifecycle** — register/migrate/remove.
7. **Exit codes** — the table, verbatim from the docs.
8. **Troubleshooting** — symptom → cause → who fixes it. Include "do not invent a key".
9. **SDK/MCP** — only if present.

Rules for the skill text:

- Commands must be copy-pasteable and real. Test one end-to-end.
- Say "ask the human" where a decision is theirs (revealing a secret, rotating a key).
- No marketing. The agent needs procedure, not positioning.
- Keep it under ~200 lines; long skills get skimmed and partially followed.

Anti-pattern to avoid: a skill that repeats `--help`. It should encode the *policy* the CLI cannot
enforce (don't print, don't inline) and the shortest path to a correct action.

## MCP server

`mycli mcp` serving JSON-RPC 2.0 over stdio. No HTTP, no auth, no port — the client spawns it.

```
initialize          → { protocolVersion: "2025-06-18", serverInfo, capabilities: { tools: {} } }
tools/list          → [ { name, description, inputSchema } ]
tools/call          → { content: [ { type: "text", text: "..." } ], isError?: true }
notifications/*     → ignore (no response)
```

Implementation rules:

- **Do not shell out to your own CLI.** Child stdout would corrupt the JSON-RPC stream. Call the
  command objects with a captured-output context instead, exactly as the tests do.
- One `readline`-style loop over stdin, one JSON object per line, response per request id.
- Unknown method → `-32601`; malformed JSON → `-32700`; bad params → `-32602`. Never crash the server;
  never write logs to stdout (stderr only).
- Keep responses under a fixed budget (e.g. 100 KB) and say when output was truncated.
- Tools mirror the CLI 1:1, with **one deliberate omission**: no tool returns an unprotected value.
  Provide `get_masked` and `exec`. If a human needs the real value, they run the CLI.

Example tool schema:

```json
{
  "name": "exec",
  "description": "Run a program with the target's values injected. Prints nothing secret. Returns the child's exit code.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "target": { "type": "string" },
      "command": { "type": "array", "items": { "type": "string" }, "minItems": 1 }
    },
    "required": ["command"]
  }
}
```

Register it:

```json
{
  "mcpServers": {
    "mycli": { "command": "mycli", "args": ["mcp"] }
  }
}
```

## Testing the surfaces

- **Skill:** run the documented sequence against a temp project with a real binary. Grep the whole
  transcript for the secret value; it must not appear. Also try the forbidden path (`cat` the file) to
  confirm the skill's rules are the only thing preventing a leak, and that a refusal is documented.
- **MCP:** spawn `deno run -A main.ts mcp --root <tmp>`, send `initialize`, `tools/list`, then
  `get_masked` and assert the raw value is absent. Send an unknown method and assert `-32601`. Assert
  stdout is valid JSON on every line.
- **Both:** verify help/version still work without a project.

## When to skip MCP

If the CLI is a one-shot transformation with no state (formatter, converter), a skill that teaches the
command is enough. MCP earns its complexity when the agent needs structured reads and writes with
policy enforced server-side.
