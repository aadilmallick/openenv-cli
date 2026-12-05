import type { Command } from "../command.ts";
import { GetCommand } from "./get.ts";
import { InitCommand } from "./init.ts";
import { ListCommand } from "./list.ts";
import { SetCommand } from "./set.ts";
import { UnsetCommand } from "./unset.ts";

/** The registry. Adding a command means adding one class and one line here. */
export const commands: Command[] = [
  new InitCommand(),
  new ListCommand(),
  new GetCommand(),
  new SetCommand(),
  new UnsetCommand(),
];

export function findCommand(name: string): Command | undefined {
  return commands.find((command) => command.name === name || command.aliases.includes(name));
}
