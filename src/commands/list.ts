import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { padColumn, truncate } from "../util.ts";

export class ListCommand extends Command {
  readonly name = "list";
  readonly summary = "List registered env files, sensitivity, and key counts";
  override readonly usage = "openenv list";
  override readonly aliases = ["ls"];
  override readonly examples = ["openenv list", "openenv list --json"];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const config = await project.config();
    const infos = [];
    for (const entry of config.envFiles) {
      infos.push(await project.describe(entry));
    }

    const headers = ["*", "FILE", "SENSITIVE", "KEYS", "STATUS", "TAGS"];
    const rows = infos.map((info) => [
      config.defaultEnvFile === info.filepath ? "*" : "",
      info.filepath,
      info.sensitive ? "yes" : "no",
      info.keys === null ? "?" : String(info.keys),
      info.status,
      info.tags.join(","),
    ]);
    const widths = headers.map((header, column) =>
      Math.max(header.length, ...rows.map((row) => row[column].length))
    );
    const lines = [
      headers.map((header, column) => padColumn(header, widths[column])).join("  "),
      widths.map((width) => "-".repeat(width)).join("  "),
      ...rows.map((row) =>
        row.map((cell, column) => padColumn(truncate(cell, 40), widths[column])).join("  ")
          .trimEnd()
      ),
    ];
    const requiredProblems: string[] = [];
    for (const info of infos) {
      if (info.requiredKeys.length === 0 || info.keys === null || info.status !== "ok") continue;
      const missing = await missingRequired(project, info.filepath, info.requiredKeys);
      if (missing.length > 0) {
        requiredProblems.push(`${info.filepath}: missing ${missing.join(", ")}`);
      }
    }
    if (requiredProblems.length > 0) {
      lines.push("", "Missing required keys:", ...requiredProblems.map((line) => `  ${line}`));
    }

    return {
      text: lines.join("\n"),
      data: {
        root: project.root,
        config: project.configPath,
        defaultEnvFile: config.defaultEnvFile,
        envFiles: infos,
      },
    };
  }
}

async function missingRequired(
  project: CommandContext["project"],
  filepath: string,
  requiredKeys: string[],
): Promise<string[]> {
  const entry = (await project.config()).envFiles.find((item) => item.filepath === filepath);
  if (!entry) return [];
  const document = await project.read(entry);
  return requiredKeys.filter((key) => !document.has(key));
}
