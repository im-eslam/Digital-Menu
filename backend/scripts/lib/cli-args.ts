import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { ScriptError } from "./error-shape.ts";

export interface CommandSpec {
  readonly args: number;
  readonly options: ParseArgsOptionsConfig;
}

export interface CliParseExitCodes {
  readonly noCommand: number;
  readonly invalidOptions: number;
  readonly unknownCommand: number;
  readonly wrongArguments: number;
}

export interface ParsedCommand {
  readonly command: string;
  readonly positionals: string[];
  readonly values: Record<string, string | boolean | undefined>;
}

export function parseCliCommand(
  commands: Record<string, CommandSpec>,
  exitCodes: CliParseExitCodes
): ParsedCommand {
  const [commandName, ...rest] = process.argv.slice(2);

  if (!commandName) {
    throw new ScriptError("No command given", exitCodes.noCommand);
  }

  if (commandName.startsWith("-")) {
    throw new ScriptError(
      `Unknown option "${commandName}"`,
      exitCodes.invalidOptions
    );
  }

  const command = Object.hasOwn(commands, commandName)
    ? commands[commandName]
    : undefined;
  if (!command) {
    throw new ScriptError(
      `Unknown command "${commandName}"`,
      exitCodes.unknownCommand
    );
  }

  let parsed;
  try {
    parsed = parseArgs({
      args: rest,
      allowPositionals: true,
      options: command.options,
    });
  } catch (error) {
    throw new ScriptError(
      error instanceof Error ? error.message : String(error),
      exitCodes.invalidOptions,
      error
    );
  }

  if (parsed.positionals.length !== command.args) {
    throw new ScriptError(
      `Wrong number of arguments for "${commandName}"`,
      exitCodes.wrongArguments
    );
  }

  return {
    command: commandName,
    positionals: parsed.positionals,
    values: parsed.values as ParsedCommand["values"],
  };
}
