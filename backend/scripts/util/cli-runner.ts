import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { ScriptError } from "./error-shape.ts";

export interface CommandSpec {
  readonly args: number;
  readonly options: ParseArgsOptionsConfig;
}

export type ParsedOptionValues = Record<
  string,
  string | boolean | (string | boolean)[] | undefined
>;

export interface CliParseExitCodes {
  readonly noCommand: number;
  readonly invalidOptions: number;
  readonly unknownCommand: number;
  readonly wrongArguments: number;
}

export type ParsedCliCommand<TCommand extends string> =
  | {
      readonly ok: true;
      readonly command: TCommand;
      readonly positionals: string[];
      readonly values: ParsedOptionValues;
    }
  | {
      readonly ok: false;
      readonly exitCode: number;
    };

export function parseCliCommand<TCommands extends Record<string, CommandSpec>>(
  commands: TCommands,
  usage: string,
  exitCodes: CliParseExitCodes
): ParsedCliCommand<Extract<keyof TCommands, string>> {
  const [commandName, ...rest] = process.argv.slice(2);

  if (!commandName) {
    console.error(`No command given\n\n${usage}`);
    return { ok: false, exitCode: exitCodes.noCommand };
  }

  if (commandName.startsWith("-")) {
    console.error(`Unknown option "${commandName}"\n\n${usage}`);
    return { ok: false, exitCode: exitCodes.invalidOptions };
  }

  if (!Object.hasOwn(commands, commandName)) {
    console.error(`Unknown command "${commandName}"\n\n${usage}`);
    return { ok: false, exitCode: exitCodes.unknownCommand };
  }

  const typedCommandName = commandName as Extract<keyof TCommands, string>;
  const command = commands[typedCommandName];

  let parsed;
  try {
    parsed = parseArgs({
      args: rest,
      allowPositionals: true,
      options: command.options,
    });
  } catch (error) {
    console.error(
      `${error instanceof Error ? error.message : error}\n\n${usage}`
    );
    return { ok: false, exitCode: exitCodes.invalidOptions };
  }

  const { values, positionals } = parsed;

  if (positionals.length !== command.args) {
    console.error(
      `Wrong number of arguments for "${typedCommandName}"\n\n${usage}`
    );
    return { ok: false, exitCode: exitCodes.wrongArguments };
  }

  return {
    ok: true,
    command: typedCommandName,
    positionals,
    values,
  };
}

export function finishCli(
  result: Promise<number>,
  usage: string,
  exitCodes: { readonly unexpectedError: number }
): Promise<void> {
  return result
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      if (error instanceof ScriptError) {
        console.error(`${error.message}\n\n${usage}`);
        process.exitCode = error.exitCode;
        return;
      }
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = exitCodes.unexpectedError;
    });
}
