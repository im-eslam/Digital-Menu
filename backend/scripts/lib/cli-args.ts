import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { Outcome } from "../../common/returns.ts";

export interface CommandSpec {
  readonly args: number;
  readonly options: ParseArgsOptionsConfig;
}

export interface ParsedCommand<Command extends string = string> {
  readonly command: Command;
  readonly positionals: string[];
  readonly values: Record<string, string | boolean | undefined>;
}

export type CliFailureReason =
  "no_command" | "invalid_options" | "unknown_command" | "wrong_arguments";

export function parseCliCommand<T extends Record<string, CommandSpec>>(
  commands: T
): Outcome<ParsedCommand<Extract<keyof T, string>>, CliFailureReason> {
  const [commandName, ...rest] = process.argv.slice(2);

  if (!commandName) {
    return Outcome.fail("no_command", "no command given");
  }

  if (commandName.startsWith("-")) {
    return Outcome.fail("invalid_options", `unknown option "${commandName}"`);
  }

  const command = Object.hasOwn(commands, commandName)
    ? commands[commandName]
    : undefined;
  if (!command) {
    return Outcome.fail("unknown_command", `unknown command "${commandName}"`);
  }

  let parsed;
  try {
    parsed = parseArgs({
      args: rest,
      allowPositionals: true,
      options: command.options,
    });
  } catch (error) {
    return Outcome.fail(
      "invalid_options",
      error instanceof Error ? error.message : error
    );
  }

  if (parsed.positionals.length !== command.args) {
    return Outcome.fail(
      "wrong_arguments",
      `wrong number of arguments for "${commandName}"`
    );
  }

  return Outcome.ok({
    command: commandName as Extract<keyof T, string>,
    positionals: parsed.positionals,
    values: parsed.values as ParsedCommand["values"],
  });
}
