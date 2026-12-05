import type { Args, OptionSpec } from "./args.ts";
import type { Store } from "./app.ts";

/**
 * Everything a command is allowed to touch. Commands never read Deno.args, never call Deno.exit, and
 * never write to stdout directly — that is what makes them testable and reusable over MCP.
 */
export interface CommandContext {
  store: Store;
  args: Args;
  json: boolean;
  quiet: boolean;
  color: boolean;
  cwd: string;
  interactive: boolean;
  stdout(text: string): void;
  stderr(text: string): void;
}

export interface CommandOutput {
  /** Human-readable output, printed verbatim unless --json produced `data`. */
  text?: string;
  /** Machine-readable payload for --json. Keep the shape stable; it is a public API. */
  data?: unknown;
  exitCode?: number;
}

/** One command, self-contained: metadata for help + a single execute() behavior. */
export abstract class Command {
  abstract readonly name: string;
  abstract readonly summary: string;
  readonly usage: string = "";
  readonly details: string = "";
  readonly examples: string[] = [];
  readonly options: OptionSpec[] = [];
  readonly aliases: string[] = [];
  /** `init`-style commands opt out of config discovery. */
  readonly requiresConfig: boolean = true;

  /** May be synchronous: commands with no IO do not need to be async. */
  abstract execute(ctx: CommandContext): Promise<CommandOutput> | CommandOutput;
}
