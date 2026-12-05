import { spawnSync } from "node:child_process";
import pg from "pg";
import { env } from "../util/env.ts";
import {
  finishCli,
  parseCliCommand,
  type CommandSpec,
} from "./util/cli-runner.ts";
import { ScriptError } from "./util/error-shape.ts";

const USAGE = `Usage: npm run db -- <command> [options]

Commands:
  help
  generate   Generate a new migration from schema changes (Drizzle Kit)
  migrate    Apply all pending migrations (Drizzle Kit)
  reset      Drop all tables and recreate an empty schema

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
  reset: {
    args: 0,
    options: {
      yes: { type: "boolean" },
    },
  },
} satisfies Record<string, CommandSpec>;

const EXIT_CODE = {
  success: 0,
  invalidOptions: 1,
  noCommand: 2,
  unknownCommand: 3,
  wrongArguments: 4,
  resetWithoutConfirmation: 5,
  unexpectedError: 6,
} as const;

function runDrizzleKit(command: "generate" | "migrate"): void {
  const result = spawnSync("npx", ["drizzle-kit", command], {
    stdio: "inherit",
    shell: true,
  });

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
    console.log("Done. Run npm run db -- migrate to rebuild the tables.");
  } finally {
    await client.end();
  }
}

async function main(): Promise<number> {
  const parsed = parseCliCommand(COMMANDS, USAGE, EXIT_CODE);
  if (!parsed.ok) {
    return parsed.exitCode;
  }

  const { command, values } = parsed;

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
  }
}

finishCli(main(), USAGE, EXIT_CODE);
