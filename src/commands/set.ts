import type { OptionSpec } from "../args.ts";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { isValidKey } from "../dotenv.ts";
import { UsageError } from "../errors.ts";

export class SetCommand extends Command {
  readonly name = "set";
  readonly summary = "Create or update a key in an env file";
  override readonly usage = "openenv set [options] <file> <key> [value]";
  override readonly details =
    "Omit the value to read it from stdin, which keeps secrets out of shell history.\n" +
    "Values are never echoed back.";
  override readonly examples = [
    "printf '%s' \"$TOKEN\" | openenv set .env API_TOKEN --stdin",
    "openenv set .env API_URL https://api.example.com",
    "openenv set .env.production STRIPE_KEY --stdin < stripe.txt",
  ];
  override readonly options: OptionSpec[] = [
    { name: "stdin", type: "boolean", description: "Read the value from stdin" },
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const project = ctx.project;
    const entry = await project.file(ctx.args.requirePositional(0, "file"));
    const key = ctx.args.requirePositional(1, "key");
    if (!isValidKey(key)) {
      throw new UsageError(
        `Invalid environment variable name "${key}".`,
        "Use letters, digits, underscores, and dots, starting with a letter or underscore.",
      );
    }

    const inline = ctx.args.positionalAt(2);
    const readFromStdin = ctx.args.boolean("stdin") || inline === undefined;
    let value: string;
    if (readFromStdin) {
      if (Deno.stdin.isTerminal()) {
        throw new UsageError(
          `No value given for ${key}, and stdin is a terminal.`,
          `Pipe it in: printf '%s' \"$VALUE\" | openenv set ${entry.filepath} ${key} --stdin`,
        );
      }
      value = (await new Response(Deno.stdin.readable).text()).replace(/\r?\n$/, "");
    } else {
      value = inline;
    }

    const document = await project.read(entry);
    const existed = document.has(key);
    document.set(key, value);
    await project.write(entry, document);

    return {
      text: `${existed ? "Updated" : "Added"} ${key} in ${entry.filepath}.`,
      data: {
        file: entry.filepath,
        key,
        action: existed ? "updated" : "created",
        sensitive: entry.sensitive,
      },
    };
  }
}
