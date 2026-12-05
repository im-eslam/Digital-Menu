import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db.ts";
import { CLIENT_LIMITS, clients } from "../schema/_index.ts";
import {
  finishCli,
  parseCliCommand,
  type CommandSpec,
} from "./util/cli-runner.ts";
import { ScriptError } from "./util/error-shape.ts";

const USAGE = `Usage: npm run clients -- <command> [arguments] [options]

Commands:
  help
  list                   Show every client and whether it is active
  create <id> <name>     Create an active client
  edit <id> [options]    Change a client. At least one option is required
  delete <id> --yes      Permanently delete a client and all its admins and reviews

Options for edit:
  --name <name>          New display name
  --new-id <new-id>      New ID, the identifier used in URLs
  --is-active <true|false>  true enables the client, false disables it. Data is kept either way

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
      "new-id": { type: "string" },
      "is-active": { type: "string" },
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
  invalidOptions: 1,
  noCommand: 2,
  unknownCommand: 3,
  wrongArguments: 4,
  editWithoutOptions: 5,
  deleteWithoutConfirmation: 6,
  invalidId: 7,
  invalidName: 8,
  invalidActive: 9,
  clientNotFound: 10,
  duplicateId: 11,
  unexpectedError: 12,
} as const;

const idSchema = z
  .string()
  .min(CLIENT_LIMITS.id.min)
  .max(CLIENT_LIMITS.id.max)
  .regex(CLIENT_LIMITS.id.pattern);

const nameSchema = z
  .string()
  .trim()
  .min(CLIENT_LIMITS.name.min)
  .max(CLIENT_LIMITS.name.max);

class Validate {
  static id(raw: string): string {
    const result = idSchema.safeParse(raw);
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
    const result = nameSchema.safeParse(raw);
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
      `Invalid --is-active "${raw}". Use true or false.`,
      EXIT_CODE.invalidActive,
      { value: raw, expected: ["true", "false"] }
    );
  }
}

async function list(): Promise<void> {
  const rows = await db
    .select({
      id: clients.id,
      name: clients.name,
      isActive: clients.isActive,
    })
    .from(clients)
    .orderBy(asc(clients.id));

  if (rows.length === 0) {
    console.log("No clients yet. Create one with: create <id> <name>");
    return;
  }

  console.table(rows);
}

async function create(rawId: string, rawName: string): Promise<void> {
  const id = Validate.id(rawId);
  const name = Validate.name(rawName);

  const [taken] = await db
    .select({ id: clients.id })
    .from(clients)
    .where(eq(clients.id, id))
    .limit(1);

  if (taken) {
    throw new ScriptError(
      `ID "${id}" is already taken`,
      EXIT_CODE.duplicateId,
      { id }
    );
  }

  await db.insert(clients).values({ id, name });
  console.log(`Created "${id}"`);
}

async function edit(
  rawId: string,
  options: { name?: string; newId?: string; isActive?: string }
): Promise<void> {
  const name =
    options.name !== undefined ? Validate.name(options.name) : undefined;
  const id =
    options.newId !== undefined ? Validate.id(options.newId) : undefined;
  const isActive =
    options.isActive !== undefined
      ? Validate.isActive(options.isActive)
      : undefined;

  const [current] = await db
    .select()
    .from(clients)
    .where(eq(clients.id, rawId))
    .limit(1);

  if (!current) {
    throw new ScriptError(`No client "${rawId}"`, EXIT_CODE.clientNotFound, {
      id: rawId,
    });
  }

  if (id !== undefined && id !== current.id) {
    const [taken] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, id))
      .limit(1);

    if (taken) {
      throw new ScriptError(
        `ID "${id}" is already taken`,
        EXIT_CODE.duplicateId,
        { id }
      );
    }
  }

  await db
    .update(clients)
    .set({ name, id, isActive, updatedAt: new Date() })
    .where(eq(clients.id, current.id));

  console.log(`Updated "${id ?? current.id}"`);
}

async function remove(rawId: string): Promise<void> {
  const [current] = await db
    .select()
    .from(clients)
    .where(eq(clients.id, rawId))
    .limit(1);

  if (!current) {
    throw new ScriptError(`No client "${rawId}"`, EXIT_CODE.clientNotFound, {
      id: rawId,
    });
  }

  await db.delete(clients).where(eq(clients.id, current.id));
  console.log(`Deleted "${current.id}" and all of its data`);
}

async function main(): Promise<number> {
  const parsed = parseCliCommand(COMMANDS, USAGE, EXIT_CODE);
  if (!parsed.ok) {
    return parsed.exitCode;
  }

  const { command, positionals, values } = parsed;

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
      const newId = values["new-id"] as string | undefined;
      const isActive = values["is-active"] as string | undefined;

      if (name === undefined && newId === undefined && isActive === undefined) {
        throw new ScriptError(
          "edit needs at least one option: --name, --new-id, or --is-active",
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
  }
}

finishCli(main(), USAGE, EXIT_CODE).finally(() => db.$client.end());
