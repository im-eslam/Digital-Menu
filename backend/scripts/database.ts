import { spawnSync } from "node:child_process";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import path from "node:path";
import pg from "pg";
import { env } from "../lib/env.ts";
import { parseCliCommand, type CommandSpec } from "./lib/cli-args.ts";
import { ScriptError } from "./lib/error-shape.ts";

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
  help: {
    args: 0,
    options: {},
  },
  generate: {
    args: 0,
    options: {},
  },
  migrate: {
    args: 0,
    options: {},
  },
  studio: {
    args: 0,
    options: {},
  },
  reset: {
    args: 0,
    options: {
      yes: { type: "boolean" },
    },
  },
} satisfies Record<string, CommandSpec>;

const EXIT_CODE = {
  success: 0,
  noCommand: 101,
  invalidOptions: 102,
  unknownCommand: 103,
  wrongArguments: 104,
  resetWithoutConfirmation: 201,
  unexpectedError: 255,
} as const;

function runDrizzleKit(command: "generate" | "migrate" | "studio"): void {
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
    return;
  }

  if (result.status !== 0) {
    throw new ScriptError(
      `drizzle-kit ${command} failed with exit code ${result.status}`,
      EXIT_CODE.unexpectedError
    );
  }
}

async function reset(): Promise<void> {
  const target = new URL(env.databaseUrl);
  console.log(`Resetting ${target.hostname}${target.pathname}`);

  const client = new pg.Client({ connectionString: env.databaseUrl });
  await client.connect();

  try {
    await client.query(`
      DROP SCHEMA IF EXISTS drizzle CASCADE;
      DROP SCHEMA IF EXISTS public CASCADE;
      CREATE SCHEMA public;
    `);
    console.log(
      "Done. Run npm run script:database -- migrate to rebuild the tables."
    );
  } finally {
    await client.end();
  }
}

async function main(): Promise<number> {
  const { command, values } = parseCliCommand(COMMANDS, EXIT_CODE);

  switch (command) {
    case "help": {
      console.log(USAGE);
      return EXIT_CODE.success;
    }

    case "generate": {
      runDrizzleKit("generate");
      return EXIT_CODE.success;
    }

    case "migrate": {
      runDrizzleKit("migrate");
      return EXIT_CODE.success;
    }

    case "studio": {
      runDrizzleKit("studio");
      return EXIT_CODE.success;
    }

    case "reset": {
      if (!values.yes) {
        throw new ScriptError(
          "reset is permanent. Add --yes to confirm.",
          EXIT_CODE.resetWithoutConfirmation
        );
      }

      await reset();
      return EXIT_CODE.success;
    }

    default:
      return EXIT_CODE.unknownCommand;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    if (error instanceof ScriptError) {
      console.error(`${error.message}\n\n${USAGE}`);
      process.exitCode = error.exitCode;
      return;
    }
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = EXIT_CODE.unexpectedError;
  });
