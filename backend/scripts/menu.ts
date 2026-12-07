import { DrizzleQueryError, eq } from "drizzle-orm";
import pg from "pg";
import { db } from "../db.ts";
import { currencySchema } from "../features/menu/dtos/menu-write-dto.ts";
import { clients, MENU_LIMITS, menuConfig } from "../schema/_index.ts";
import { parseCliCommand, type CommandSpec } from "./util/cli-args.ts";
import { ScriptError } from "./util/error-shape.ts";

const USAGE = `npm run menu -- <command>

Commands:
  help
  init <clientId> [options]  Create the initial menu configuration for a client

Options for init:
  --currency <value>         Required. Currency code or symbol (1–${MENU_LIMITS.currency.max} characters)

Quote values that contain spaces.`;

const COMMANDS = {
  help: {
    args: 0,
    options: {},
  },
  init: {
    args: 1,
    options: {
      currency: { type: "string" },
    },
  },
} satisfies Record<string, CommandSpec>;

const EXIT_CODE = {
  success: 0,
  noCommand: 101,
  invalidOptions: 102,
  unknownCommand: 103,
  wrongArguments: 104,
  invalidCurrency: 201,
  clientNotFound: 202,
  menuAlreadyExists: 203,
  unexpectedError: 301,
} as const;

const PG_UNIQUE_VIOLATION = "23505";
const PG_FOREIGN_KEY_VIOLATION = "23503";

class Validate {
  static currency(raw: string | undefined): string {
    if (raw === undefined) {
      throw new ScriptError(
        "init requires --currency <value>.",
        EXIT_CODE.invalidCurrency
      );
    }

    const result = currencySchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid --currency "${raw}". Use 1–${MENU_LIMITS.currency.max} characters.`,
        EXIT_CODE.invalidCurrency,
        { value: raw, error: result.error }
      );
    }
    return result.data;
  }
}

class MenuConfigRepository {
  static async clientExists(clientId: string): Promise<boolean> {
    if (clientId.includes("\0")) {
      return false;
    }
    const [row] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);
    return row !== undefined;
  }

  static async exists(clientId: string): Promise<boolean> {
    const [row] = await db
      .select({ clientId: menuConfig.clientId })
      .from(menuConfig)
      .where(eq(menuConfig.clientId, clientId))
      .limit(1);
    return row !== undefined;
  }

  static async insert(clientId: string, currency: string): Promise<void> {
    await db.insert(menuConfig).values({ clientId, currency });
  }
}

async function init(
  clientId: string,
  rawCurrency: string | undefined
): Promise<void> {
  const currency = Validate.currency(rawCurrency);

  if (!(await MenuConfigRepository.clientExists(clientId))) {
    throw new ScriptError(`No client "${clientId}"`, EXIT_CODE.clientNotFound, {
      clientId,
    });
  }

  if (await MenuConfigRepository.exists(clientId)) {
    throw new ScriptError(
      `Menu config already exists for client "${clientId}"`,
      EXIT_CODE.menuAlreadyExists,
      { clientId }
    );
  }

  try {
    await MenuConfigRepository.insert(clientId, currency);
  } catch (error) {
    const pgError = error instanceof DrizzleQueryError ? error.cause : error;
    if (pgError instanceof pg.DatabaseError) {
      if (pgError.code === PG_UNIQUE_VIOLATION) {
        throw new ScriptError(
          `Menu config already exists for client "${clientId}"`,
          EXIT_CODE.menuAlreadyExists,
          error
        );
      }
      if (pgError.code === PG_FOREIGN_KEY_VIOLATION) {
        throw new ScriptError(
          `No client "${clientId}"`,
          EXIT_CODE.clientNotFound,
          error
        );
      }
    }
    throw error;
  }

  console.log(`Initialized menu for "${clientId}" (currency: ${currency})`);
}

async function main(): Promise<number> {
  const { command, positionals, values } = parseCliCommand(COMMANDS, EXIT_CODE);

  switch (command) {
    case "help": {
      console.log(USAGE);
      return EXIT_CODE.success;
    }

    case "init": {
      const [clientId] = positionals;
      const currency = values["currency"] as string | undefined;
      await init(clientId, currency);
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
  })
  .finally(() => db.$client.end());
