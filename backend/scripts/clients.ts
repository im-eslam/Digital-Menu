import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../lib/db.ts";
import { CLIENT_LIMITS, clients } from "../schema/_index.ts";
import { parseCliCommand, type CommandSpec } from "./lib/cli-args.ts";
import { ScriptError } from "./lib/error-shape.ts";

type Client = typeof clients.$inferSelect;

const USAGE = `npm run script:clients -- <command>

Commands:
  help
  list                          Show every client: id, name, path, active status
  create <id> <path> <name>     Create an active client
  edit <id> [options]           Change name/id/path. At least one option is required
  enable <id>                   Re-activate a disabled client
  disable <id>                  Deactivate a client without deleting its data
  delete <id> --yes             Permanently delete a client

Options for edit:
  --name <name>                 New display name
  --id <new-id>                 New internal ID
  --path <new-path>             New public URL path

Options for delete:
  --yes                         Required. Confirms the permanent delete, which cannot be undone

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
    args: 3,
    options: {},
  },
  edit: {
    args: 1,
    options: {
      name: { type: "string" },
      id: { type: "string" },
      path: { type: "string" },
    },
  },
  enable: {
    args: 1,
    options: {},
  },
  disable: {
    args: 1,
    options: {},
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
  invalidPath: 204,
  invalidName: 205,
  clientNotFound: 206,
  duplicateId: 207,
  duplicatePath: 208,
  unexpectedError: 301,
} as const;

class Validate {
  static idSchema = z
    .string()
    .min(CLIENT_LIMITS.id.min)
    .max(CLIENT_LIMITS.id.max)
    .regex(CLIENT_LIMITS.id.pattern);

  static pathSchema = z
    .string()
    .min(CLIENT_LIMITS.path.min)
    .max(CLIENT_LIMITS.path.max)
    .regex(CLIENT_LIMITS.path.pattern);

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

  static path(raw: string): string {
    const result = Validate.pathSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid path "${raw}". Use ${CLIENT_LIMITS.path.min}–${CLIENT_LIMITS.path.max} lowercase letters or digits, separated by single hyphens.`,
        EXIT_CODE.invalidPath,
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
}

class ClientRepository {
  static async getAll(): Promise<Client[]> {
    return db.select().from(clients).orderBy(asc(clients.id));
  }

  static async getById(id: string): Promise<Client | null> {
    const [row] = await db
      .select()
      .from(clients)
      .where(eq(clients.id, id))
      .limit(1);
    return row ?? null;
  }

  static async getByPath(path: string): Promise<Client | null> {
    const [row] = await db
      .select()
      .from(clients)
      .where(eq(clients.path, path))
      .limit(1);
    return row ?? null;
  }

  static async insert(id: string, name: string, path: string): Promise<void> {
    await db.insert(clients).values({ id, name, path });
  }

  static async update(
    currentId: string,
    patch: { name?: string; id?: string; path?: string }
  ): Promise<void> {
    await db
      .update(clients)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(clients.id, currentId));
  }

  static async setActive(id: string, isActive: boolean): Promise<void> {
    await db
      .update(clients)
      .set({ isActive, updatedAt: new Date() })
      .where(eq(clients.id, id));
  }

  static async delete(id: string): Promise<void> {
    await db.delete(clients).where(eq(clients.id, id));
  }
}

async function assertIdAvailable(id: string): Promise<void> {
  if ((await ClientRepository.getById(id)) !== null) {
    throw new ScriptError(
      `ID "${id}" is already taken`,
      EXIT_CODE.duplicateId,
      { id }
    );
  }
}

async function assertPathAvailable(path: string): Promise<void> {
  if ((await ClientRepository.getByPath(path)) !== null) {
    throw new ScriptError(
      `Path "${path}" is already taken`,
      EXIT_CODE.duplicatePath,
      { path }
    );
  }
}

async function requireClient(id: string): Promise<Client> {
  const client = await ClientRepository.getById(id);
  if (client === null) {
    throw new ScriptError(`No client "${id}"`, EXIT_CODE.clientNotFound, {
      id,
    });
  }
  return client;
}

async function list(): Promise<void> {
  const rows = await ClientRepository.getAll();

  if (rows.length === 0) {
    console.log("No clients yet. Create one with: create <id> <path> <name>");
    return;
  }

  console.table(rows);
}

async function create(
  rawId: string,
  rawPath: string,
  rawName: string
): Promise<void> {
  const id = Validate.id(rawId);
  const path = Validate.path(rawPath);
  const name = Validate.name(rawName);

  await assertIdAvailable(id);
  await assertPathAvailable(path);

  await ClientRepository.insert(id, name, path);
  console.log(`Created "${id}" (path: "${path}")`);
}

async function edit(
  rawId: string,
  options: { name?: string; newId?: string; newPath?: string }
): Promise<void> {
  const name =
    options.name !== undefined ? Validate.name(options.name) : undefined;
  const newId =
    options.newId !== undefined ? Validate.id(options.newId) : undefined;
  const newPath =
    options.newPath !== undefined ? Validate.path(options.newPath) : undefined;

  const client = await requireClient(rawId);

  if (newId !== undefined && newId !== client.id) {
    await assertIdAvailable(newId);
  }

  if (newPath !== undefined && newPath !== client.path) {
    await assertPathAvailable(newPath);
  }

  await ClientRepository.update(rawId, { name, id: newId, path: newPath });
  console.log(`Updated "${newId ?? rawId}"`);
}

async function enable(rawId: string): Promise<void> {
  await requireClient(rawId);

  await ClientRepository.setActive(rawId, true);
  console.log(`Enabled "${rawId}" (isActive: true)`);
}

async function disable(rawId: string): Promise<void> {
  await requireClient(rawId);

  await ClientRepository.setActive(rawId, false);
  console.log(`Disabled "${rawId}" (isActive: false)`);
}

async function remove(rawId: string): Promise<void> {
  await requireClient(rawId);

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
      const [id, path, name] = positionals;
      await create(id, path, name);
      return EXIT_CODE.success;
    }

    case "edit": {
      const [id] = positionals;
      const name = values["name"] as string | undefined;
      const newId = values["id"] as string | undefined;
      const newPath = values["path"] as string | undefined;

      if (name === undefined && newId === undefined && newPath === undefined) {
        throw new ScriptError(
          "edit needs at least one option: --name, --id, or --path",
          EXIT_CODE.editWithoutOptions,
          { id }
        );
      }

      await edit(id, { name, newId, newPath });
      return EXIT_CODE.success;
    }

    case "enable": {
      const [id] = positionals;
      await enable(id);
      return EXIT_CODE.success;
    }

    case "disable": {
      const [id] = positionals;
      await disable(id);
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
