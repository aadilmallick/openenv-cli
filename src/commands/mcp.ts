import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { serveMcp } from "../mcp/server.ts";

export class McpCommand extends Command {
  readonly name = "mcp";
  readonly summary = "Run a local Model Context Protocol server over stdio";
  override readonly usage = "openenv mcp [--root <dir>]";
  override readonly details =
    "Speaks JSON-RPC 2.0 on stdin/stdout with one message per line. Tools read and\n" +
    "write the same env files as the CLI, but values from sensitive files stay masked\n" +
    "and programs run through `exec` instead of exposing secrets to the client.";
  override readonly examples = [
    "openenv mcp",
    "openenv mcp --json   # ignored; MCP output is always protocol JSON",
  ];
  override readonly options: OptionSpec[] = [];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    await serveMcp({ project: ctx.project });
    return { text: "" };
  }
}
