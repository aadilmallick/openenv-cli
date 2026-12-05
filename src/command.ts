import type { Args, OptionSpec } from "./args.ts";
import type { Project } from "./project.ts";

export interface CommandContext {
  project: Project;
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
  /** Human-readable output, printed verbatim unless --json is used. */
  text?: string;
  /** Machine-readable payload printed when --json is used. */
  data?: unknown;
  exitCode?: number;
}

/**
 * One CLI command, self-contained.
 *
 * The command pattern keeps each operation independent of argv parsing and
 * terminal IO, so the same object graph can be reused to expose openenv over
 * MCP, an HTTP API, or the SDK without duplicating business logic.
 */
export abstract class Command {
  abstract readonly name: string;
  abstract readonly summary: string;
  readonly usage: string = "";
  readonly details: string = "";
  readonly examples: string[] = [];
  readonly options: OptionSpec[] = [];
  readonly aliases: string[] = [];
  /** `init` is the only command that runs without an existing openenv.json. */
  readonly requiresConfig: boolean = true;

  abstract execute(ctx: CommandContext): Promise<CommandOutput>;
}
