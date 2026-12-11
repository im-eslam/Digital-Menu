import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../lib/db.ts";
import { CLIENT_LIMITS, clients } from "../schema/_index.ts";
import { parseCliCommand, type CommandSpec } from "./util/cli-args.ts";
import { ScriptError } from "./util/error-shape.ts";

const USAGE = `npm run clients -- <command>

Commands:
  help
  list                   Show every client and whether it is active
  create <id> <name>     Create an active client
  edit <id> [options]    Change a client. At least one option is required
  delete <id> [options]  Permanently delete a client and all its admins and reviews

Options for edit:
  --name <name>          New display name
  --id <new-id>          New ID, the identifier used in URLs
  --active <true|false>  true enables the client, false disables it. Data is kept either way

Options for delete:
  --yes                  Required. Confirms the permanent delete, which cannot be undone

Quote values that contain spaces.`;

const COMMANDS = {
  help: {
    args: 0,
    options: {},
  },
  list: {
    args: 0,
    options: {},
  },
  create: {
    args: 2,
    options: {},
  },
  edit: {
    args: 1,
    options: {
      name: { type: "string" },
      id: { type: "string" },
      active: { type: "string" },
    },
  },
  delete: {
    args: 1,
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
  editWithoutOptions: 201,
  deleteWithoutConfirmation: 202,
  invalidId: 203,
  invalidName: 204,
  invalidActive: 205,
  clientNotFound: 206,
  duplicateId: 207,
  unexpectedError: 301,
} as const;

class Validate {
  static idSchema = z
    .string()
    .min(CLIENT_LIMITS.id.min)
    .max(CLIENT_LIMITS.id.max)
    .regex(CLIENT_LIMITS.id.pattern);

  static nameSchema = z
    .string()
    .trim()
    .min(CLIENT_LIMITS.name.min)
    .max(CLIENT_LIMITS.name.max);

  static id(raw: string): string {
    const result = Validate.idSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid ID "${raw}". Use ${CLIENT_LIMITS.id.min}–${CLIENT_LIMITS.id.max} lowercase letters or digits, separated by single hyphens.`,
        EXIT_CODE.invalidId,
        { value: raw, error: result.error }
      );
    }
    return result.data;
  }

  static name(raw: string): string {
    const result = Validate.nameSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid name "${raw}". Use ${CLIENT_LIMITS.name.min}–${CLIENT_LIMITS.name.max} characters.`,
        EXIT_CODE.invalidName,
        { value: raw, error: result.error }
      );
    }
    return result.data;
  }

  static isActive(raw: string): boolean {
    if (raw === "true") return true;
    if (raw === "false") return false;
    throw new ScriptError(
      `Invalid --active "${raw}". Use true or false.`,
      EXIT_CODE.invalidActive,
      { value: raw, expected: ["true", "false"] }
    );
  }
}

class ClientRepository {
  static async list(): Promise<
    { id: string; name: string; isActive: boolean }[]
  > {
    return db
      .select({
        id: clients.id,
        name: clients.name,
        isActive: clients.isActive,
      })
      .from(clients)
      .orderBy(asc(clients.id));
  }

  static async exists(id: string): Promise<boolean> {
    const [row] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, id))
      .limit(1);
    return row !== undefined;
  }

  static async insert(id: string, name: string): Promise<void> {
    await db.insert(clients).values({ id, name });
  }

  static async update(
    currentId: string,
    patch: { name?: string; id?: string; isActive?: boolean }
  ): Promise<void> {
    await db
      .update(clients)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(clients.id, currentId));
  }

  static async delete(id: string): Promise<void> {
    await db.delete(clients).where(eq(clients.id, id));
  }
}

async function assertIdAvailable(id: string): Promise<void> {
  if (await ClientRepository.exists(id)) {
    throw new ScriptError(
      `ID "${id}" is already taken`,
      EXIT_CODE.duplicateId,
      { id }
    );
  }
}

async function assertClientExists(id: string): Promise<void> {
  if (!(await ClientRepository.exists(id))) {
    throw new ScriptError(`No client "${id}"`, EXIT_CODE.clientNotFound, {
      id,
    });
  }
}

async function list(): Promise<void> {
  const rows = await ClientRepository.list();

  if (rows.length === 0) {
    console.log("No clients yet. Create one with: create <id> <name>");
    return;
  }

  console.table(rows);
}

async function create(rawId: string, rawName: string): Promise<void> {
  const id = Validate.id(rawId);
  const name = Validate.name(rawName);

  await assertIdAvailable(id);

  await ClientRepository.insert(id, name);
  console.log(`Created "${id}"`);
}

async function edit(
  rawId: string,
  options: { name?: string; newId?: string; isActive?: string }
): Promise<void> {
  const name =
    options.name !== undefined ? Validate.name(options.name) : undefined;
  const newId =
    options.newId !== undefined ? Validate.id(options.newId) : undefined;
  const isActive =
    options.isActive !== undefined
      ? Validate.isActive(options.isActive)
      : undefined;

  await assertClientExists(rawId);

  if (newId !== undefined && newId !== rawId) {
    await assertIdAvailable(newId);
  }

  await ClientRepository.update(rawId, { name, id: newId, isActive });
  console.log(`Updated "${newId ?? rawId}"`);
}

async function remove(rawId: string): Promise<void> {
  await assertClientExists(rawId);

  await ClientRepository.delete(rawId);
  console.log(`Deleted "${rawId}" and all of its data`);
}

async function main(): Promise<number> {
  const { command, positionals, values } = parseCliCommand(COMMANDS, EXIT_CODE);

  switch (command) {
    case "help": {
      console.log(USAGE);
      return EXIT_CODE.success;
    }

    case "list": {
      await list();
      return EXIT_CODE.success;
    }

    case "create": {
      const [id, name] = positionals;
      await create(id, name);
      return EXIT_CODE.success;
    }

    case "edit": {
      const [id] = positionals;
      const name = values["name"] as string | undefined;
      const newId = values["id"] as string | undefined;
      const isActive = values["active"] as string | undefined;

      if (name === undefined && newId === undefined && isActive === undefined) {
        throw new ScriptError(
          "edit needs at least one option: --name, --id, or --active",
          EXIT_CODE.editWithoutOptions,
          { id }
        );
      }

      await edit(id, { name, newId, isActive });
      return EXIT_CODE.success;
    }

    case "delete": {
      const [id] = positionals;
      if (!values.yes) {
        throw new ScriptError(
          "delete is permanent. Add --yes to confirm.",
          EXIT_CODE.deleteWithoutConfirmation,
          { id }
        );
      }

      await remove(id);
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
