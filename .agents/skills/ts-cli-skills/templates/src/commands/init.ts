import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { ConfigError } from "../errors.ts";

export class InitCommand extends Command {
  readonly name = "init";
  readonly summary = "Create {{name}}.json in the current directory";
  override readonly usage = "{{name}} init [options]";
  override readonly details =
    "Run once per project. Commands search upward from the working directory for this file.";
  override readonly requiresConfig = false;
  override readonly examples = ["{{name}} init", "{{name}} init --force"];
  override readonly options: OptionSpec[] = [
    {
      name: "force",
      type: "boolean",
      description: "Overwrite an existing config file",
    },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const store = ctx.store;
    if (await store.exists() && !ctx.args.boolean("force")) {
      throw new ConfigError(
        `Config already exists at ${store.configPath}.`,
        undefined,
        "Pass --force to overwrite it.",
      );
    }

    await store.save();
    return {
      text: `Created ${store.configPath}`,
      data: { config: store.configPath },
    };
  }
}
