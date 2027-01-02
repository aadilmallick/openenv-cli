import { GuiCommand } from "./gui.ts";
import type { Command } from "../command.ts";
import { AddCommand } from "./add.ts";
import { EncryptCommand } from "./encrypt.ts";
import { ExecCommand } from "./exec.ts";
import { GetCommand } from "./get.ts";
import { HasCommand } from "./has.ts";
import { InitCommand } from "./init.ts";
import { KeysCommand } from "./keys.ts";
import { ListCommand } from "./list.ts";
import { MaterializeCommand } from "./materialize.ts";
import { McpCommand } from "./mcp.ts";
import { RemoveCommand } from "./remove.ts";
import { SetCommand } from "./set.ts";
import { SourceCommand } from "./source.ts";
import { UnsetCommand } from "./unset.ts";
import { UpgradeCommand } from "./upgrade.ts";

export const commands: Command[] = [
  new InitCommand(),
  new GuiCommand(),
  new AddCommand(),
  new RemoveCommand(),
  new ListCommand(),
  new KeysCommand(),
  new GetCommand(),
  new HasCommand(),
  new SetCommand(),
  new UnsetCommand(),
  new SourceCommand(),
  new ExecCommand(),
  new EncryptCommand(),
  new MaterializeCommand(),
  new McpCommand(),
  new UpgradeCommand(),
];

export function findCommand(name: string): Command | undefined {
  return commands.find((command) => command.name === name || command.aliases.includes(name));
}
