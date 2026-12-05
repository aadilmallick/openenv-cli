import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { padColumn, truncate } from "../util.ts";

export class ListCommand extends Command {
  readonly name = "list";
  readonly summary = "List the keys stored in the config";
  override readonly usage = "{{name}} list [options]";
  override readonly aliases = ["ls"];
  override readonly examples = ["{{name}} list", "{{name}} list --json"];

  execute(ctx: CommandContext): CommandOutput {
    const rows = ctx.store.entries();
    if (rows.length === 0) {
      return {
        text: `No entries yet. Add one with \`{{name}} set KEY VALUE\`.`,
        data: { config: ctx.store.configPath, entries: {} },
      };
    }

    const width = Math.max(3, ...rows.map(([key]) => key.length));
    const lines = [
      `${padColumn("KEY", width)}  VALUE`,
      `${"-".repeat(width)}  ${"-".repeat(20)}`,
      ...rows.map(([key, value]) => `${padColumn(key, width)}  ${truncate(value, 60)}`),
    ];

    return {
      text: lines.join("\n"),
      data: { config: ctx.store.configPath, entries: Object.fromEntries(rows) },
    };
  }
}
