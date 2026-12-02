import { parseArgs } from "node:util";
import { spawnSync } from "node:child_process";
import pg from "pg";
import { env } from "../util/env.ts";
import { ScriptError } from "./util/error-shape.ts";

const USAGE = `Usage: npm run db -- <command> [options]

Commands:
  help
  generate   Generate a new migration from schema changes (Drizzle Kit)
  migrate    Apply all pending migrations (Drizzle Kit)
  reset      Drop all tables and recreate an empty schema

Options for reset:
  --yes      Required. Confirms the permanent reset, which cannot be undone`;

const EXIT_CODE = {
  success: 0,
  invalidOptions: 1,
  noCommand: 2,
  unknownCommand: 3,
  wrongArguments: 4,
  resetWithoutConfirmation: 5,
  unexpectedError: 6,
} as const;

const Command = {
  help: "help",
  generate: "generate",
  migrate: "migrate",
  reset: "reset",
} as const;

type Command = (typeof Command)[keyof typeof Command];

function runDrizzleKit(
  command: typeof Command.generate | typeof Command.migrate
): void {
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
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        yes: { type: "boolean" },
      },
    });
  } catch (error) {
    console.error(
      `${error instanceof Error ? error.message : error}\n\n${USAGE}`
    );
    return EXIT_CODE.invalidOptions;
  }

  const { values, positionals } = parsed;
  const [command, ...args] = positionals;

  if (command === Command.generate && args.length === 0) {
    runDrizzleKit(Command.generate);
    return EXIT_CODE.success;
  }

  if (command === Command.migrate && args.length === 0) {
    runDrizzleKit(Command.migrate);
    return EXIT_CODE.success;
  }

  if (command === Command.reset && args.length === 0) {
    if (!values.yes) {
      console.error(`reset is permanent. Add --yes to confirm.\n\n${USAGE}`);
      return EXIT_CODE.resetWithoutConfirmation;
    }
    await reset();
    return EXIT_CODE.success;
  }

  if (command === Command.help && args.length === 0) {
    console.log(USAGE);
    return EXIT_CODE.success;
  }

  if (!command) {
    console.error(`No command given\n\n${USAGE}`);
    return EXIT_CODE.noCommand;
  }

  if (
    command !== Command.generate &&
    command !== Command.migrate &&
    command !== Command.reset &&
    command !== Command.help
  ) {
    console.error(`Unknown command "${command}"\n\n${USAGE}`);
    return EXIT_CODE.unknownCommand;
  }

  console.error(`Wrong number of arguments for "${command}"\n\n${USAGE}`);
  return EXIT_CODE.wrongArguments;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode =
      error instanceof ScriptError ? error.exitCode : EXIT_CODE.unexpectedError;
  });
