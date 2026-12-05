import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { UsageError } from "../errors.ts";

const KEEP_ENV = [
  "PATH",
  "HOME",
  "USERPROFILE",
  "SYSTEMROOT",
  "COMSPEC",
  "TEMP",
  "TMP",
  "TMPDIR",
  "SHELL",
  "LANG",
  "LC_ALL",
];

export class ExecCommand extends Command {
  readonly name = "exec";
  readonly summary = "Run a command with an env file loaded into its environment";
  override readonly usage = "openenv exec [options] <file> -- <command> [args...]";
  override readonly details =
    "The agent-safe way to use secrets: values go straight into the child process\n" +
    "environment and are never printed by openenv.";
  override readonly examples = [
    "openenv exec .env -- npm run dev",
    "openenv exec .env.production -- ./deploy.sh",
    "openenv exec .env --no-inherit -- printenv APP_ENV",
  ];
  override readonly options: OptionSpec[] = [
    {
      name: "no-inherit",
      type: "boolean",
      description: "Only pass a minimal base environment plus the env file",
    },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const entry = await project.file(ctx.args.requirePositional(0, "file"));
    const command = ctx.args.rest;
    if (command.length === 0) {
      throw new UsageError(
        "No command given to exec.",
        `Example: openenv exec ${entry.filepath} -- npm run dev`,
      );
    }

    const document = await project.read(entry);
    const base = ctx.args.boolean("no-inherit") ? minimalEnv() : Deno.env.toObject();
    const env: Record<string, string> = { ...base, ...document.toRecord() };

    let status: Deno.CommandStatus;
    try {
      const child = new Deno.Command(command[0], {
        args: command.slice(1),
        env,
        cwd: ctx.cwd,
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
      });
      status = await child.spawn().status;
    } catch (error) {
      throw new UsageError(
        `Could not run "${command[0]}": ${(error as Error).message}`,
        "Check that the command exists on PATH.",
      );
    }

    return { exitCode: status.code, text: "" };
  }
}

function minimalEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of KEEP_ENV) {
    const value = Deno.env.get(key);
    if (value !== undefined) env[key] = value;
  }
  return env;
}
