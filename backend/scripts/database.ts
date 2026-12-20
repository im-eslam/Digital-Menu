import { spawnSync } from "node:child_process";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import path from "node:path";
import { Outcome } from "../common/returns.ts";
import { db } from "../lib/db.ts";
import { env } from "../lib/env.ts";
import { DatabaseRepository } from "../repositories/database.ts";
import {
  parseCliCommand,
  type CliFailureReason,
  type CommandSpec,
} from "./lib/cli-args.ts";

// #region CLI setup
setDefaultAutoSelectFamilyAttemptTimeout(2_000);

const USAGE = `npm run script:database -- <command>

Commands:
  help
  generate         Generate a new migration from schema changes (Drizzle Kit)
  migrate          Apply all pending migrations (Drizzle Kit)
  studio           Open Drizzle Studio in the browser (Drizzle Kit)
  reset [options]  Drop all tables and recreate an empty schema

Options for reset:
  --yes      Required. Confirms the permanent reset, which cannot be undone`;

const COMMANDS = {
  help: { args: 0, options: {} },
  generate: { args: 0, options: {} },
  migrate: { args: 0, options: {} },
  studio: { args: 0, options: {} },
  reset: { args: 0, options: { yes: { type: "boolean" } } },
} satisfies Record<string, CommandSpec>;

type DatabaseFailureReason =
  CliFailureReason | "reset_without_confirmation" | "drizzle_kit_failed";

const SUCCESS = 0;
const UNEXPECTED_ERROR = 255;
const EXIT_CODE: Record<DatabaseFailureReason, number> = {
  no_command: 101,
  invalid_options: 102,
  unknown_command: 103,
  wrong_arguments: 104,
  reset_without_confirmation: 201,
  drizzle_kit_failed: 202,
};
// #endregion

// #region Commands
function runDrizzleKit(
  command: "generate" | "migrate" | "studio"
): Outcome<void, "drizzle_kit_failed"> {
  const drizzleKitBin = path.resolve("node_modules/drizzle-kit/bin.cjs");
  const timeoutFlag = "--network-family-autoselection-attempt-timeout=2000";
  const nodeOptions = process.env.NODE_OPTIONS?.split(/\s+/).includes(
    timeoutFlag
  )
    ? process.env.NODE_OPTIONS
    : [process.env.NODE_OPTIONS, timeoutFlag].filter(Boolean).join(" ");

  const result = spawnSync(process.execPath, [drizzleKitBin, command], {
    stdio: "inherit",
    env: { ...process.env, NODE_OPTIONS: nodeOptions },
  });

  if (result.signal === "SIGINT") {
    return Outcome.ok();
  }

  if (result.status !== 0) {
    return Outcome.fail(
      "drizzle_kit_failed",
      `drizzle-kit ${command} failed with exit code ${result.status}`
    );
  }

  return Outcome.ok();
}

async function reset(): Promise<void> {
  const target = new URL(env.databaseUrl);
  console.log(`Resetting ${target.hostname}${target.pathname}`);

  await DatabaseRepository.resetSchema();
  console.log(
    "Done. Run npm run script:database -- migrate to rebuild the tables."
  );
}
// #endregion

// #region Entry point
async function main(): Promise<number> {
  const parsedCommand = parseCliCommand(COMMANDS);
  if (!parsedCommand.isSuccess) {
    console.error(`${parsedCommand.cause}\n\n${USAGE}`);
    return EXIT_CODE[parsedCommand.error];
  }

  const { command, values } = parsedCommand.value;

  switch (command) {
    case "help": {
      console.log(USAGE);
      return SUCCESS;
    }

    case "generate": {
      const result = runDrizzleKit("generate");
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "migrate": {
      const result = runDrizzleKit("migrate");
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "studio": {
      const result = runDrizzleKit("studio");
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "reset": {
      if (!values.yes) {
        console.error(`reset is permanent. Add --yes to confirm.\n\n${USAGE}`);
        return EXIT_CODE.reset_without_confirmation;
      }

      await reset();
      return SUCCESS;
    }

    default:
      return UNEXPECTED_ERROR;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = UNEXPECTED_ERROR;
  })
  .finally(() => db.$client.end());
// #endregion
