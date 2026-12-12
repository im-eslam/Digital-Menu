import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  adminPasswordSchema,
  adminUsernameSchema,
} from "../features/admin/dtos/admin-write-dto.ts";
import { hashPassword, verifyPassword } from "../features/admin/password.ts";
import { db } from "../lib/db.ts";
import { ADMIN_LIMITS, admins, clients, LANGUAGES } from "../schema/_index.ts";
import { parseCliCommand, type CommandSpec } from "./lib/cli-args.ts";
import { ScriptError } from "./lib/error-shape.ts";

type Admin = typeof admins.$inferSelect;
type Client = typeof clients.$inferSelect;
type Language = (typeof LANGUAGES)[number];
type TargetScope = string | null;

const USAGE = `npm run script:admins -- <command>

Commands:
  help
  list [options]                          Show active admins (all, master only, or one client)
  create <username> <password> [options]  Create an active admin
  edit [options]                          Change an admin. At least one edit option is required
  delete [options]                        Soft-delete an admin and revoke access

Options for scope (mutually exclusive; optional for list, required otherwise):
  --master                   Target the master admin (access to all clients)
  --client <id>              Target the admin for a specific client ID

Options for create:
  --language <en|ar>         Preferred UI language (default "en")

Options for edit:
  --username <new-username>  New username
  --password <new-password>  New password
  --language <en|ar>         New preferred UI language

Options for delete:
  --yes                      Required. Confirms the delete

Quote values that contain spaces.`;

const COMMANDS = {
  help: {
    args: 0,
    options: {},
  },
  list: {
    args: 0,
    options: {
      client: { type: "string" },
      master: { type: "boolean" },
    },
  },
  create: {
    args: 2,
    options: {
      client: { type: "string" },
      master: { type: "boolean" },
      language: { type: "string" },
    },
  },
  edit: {
    args: 0,
    options: {
      client: { type: "string" },
      master: { type: "boolean" },
      username: { type: "string" },
      password: { type: "string" },
      language: { type: "string" },
    },
  },
  delete: {
    args: 0,
    options: {
      client: { type: "string" },
      master: { type: "boolean" },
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
  missingScope: 201,
  invalidScope: 202,
  editWithoutOptions: 203,
  deleteWithoutConfirmation: 204,
  invalidUsername: 205,
  invalidPassword: 206,
  invalidLanguage: 207,
  clientNotFound: 208,
  adminNotFound: 209,
  adminAlreadyExists: 210,
  masterAlreadyExists: 211,
  unexpectedError: 301,
} as const;

class Validate {
  static languageSchema = z.enum(LANGUAGES);

  static username(raw: string): string {
    const result = adminUsernameSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid username "${raw}". Start with a letter or digit, and use ${ADMIN_LIMITS.username.min}–${ADMIN_LIMITS.username.max} letters, digits, ".", "_", or "-".`,
        EXIT_CODE.invalidUsername,
        { value: raw, error: result.error }
      );
    }
    return result.data;
  }

  static password(raw: string, username: string): string {
    const result = adminPasswordSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid password. Use ${ADMIN_LIMITS.password.min}–${ADMIN_LIMITS.password.max} characters.`,
        EXIT_CODE.invalidPassword,
        { error: result.error }
      );
    }
    if (result.data.toLowerCase() === username.toLowerCase()) {
      throw new ScriptError(
        "Password cannot be the same as the username.",
        EXIT_CODE.invalidPassword,
        { username }
      );
    }
    return result.data;
  }

  static language(raw: string): Language {
    const result = Validate.languageSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid --language "${raw}". Use one of: ${LANGUAGES.join(", ")}.`,
        EXIT_CODE.invalidLanguage,
        { value: raw, expected: LANGUAGES, error: result.error }
      );
    }
    return result.data;
  }
}

class AdminRepository {
  static async getClientById(clientId: string): Promise<Client | null> {
    const [row] = await db
      .select()
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);
    return row ?? null;
  }

  static async getAll(scope?: TargetScope): Promise<Admin[]> {
    return db
      .select()
      .from(admins)
      .where(
        and(
          scope !== undefined ? AdminRepository.scopeFilter(scope) : undefined,
          isNull(admins.deletedAt)
        )
      )
      .orderBy(
        sql`${admins.clientId} IS NOT NULL ASC`,
        asc(admins.clientId),
        asc(admins.username)
      );
  }

  static async getActiveMaster(): Promise<Admin | null> {
    const [row] = await db
      .select()
      .from(admins)
      .where(and(isNull(admins.clientId), isNull(admins.deletedAt)))
      .limit(1);
    return row ?? null;
  }

  static async getActiveByClientId(clientId: string): Promise<Admin | null> {
    const [row] = await db
      .select()
      .from(admins)
      .where(and(eq(admins.clientId, clientId), isNull(admins.deletedAt)))
      .limit(1);
    return row ?? null;
  }

  static async insert(values: {
    clientId: TargetScope;
    username: string;
    passwordHash: string;
    language: Language;
  }): Promise<Admin> {
    const [row] = await db.insert(admins).values(values).returning();
    return row;
  }

  static async update(
    id: number,
    patch: {
      username?: string;
      passwordHash?: string;
      language?: Language;
    }
  ): Promise<void> {
    await db
      .update(admins)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(admins.id, id), isNull(admins.deletedAt)));
  }

  static async softDelete(id: number): Promise<void> {
    const now = new Date();
    await db
      .update(admins)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(admins.id, id), isNull(admins.deletedAt)));
  }

  private static scopeFilter(scope: TargetScope) {
    return scope === null
      ? isNull(admins.clientId)
      : eq(admins.clientId, scope);
  }
}

function parseTargetScope(options: {
  client?: string;
  master?: boolean;
}): TargetScope {
  if (options.master && options.client !== undefined) {
    throw new ScriptError(
      "Use either --client <id> or --master, not both.",
      EXIT_CODE.invalidScope,
      options
    );
  }
  if (options.master) return null;
  if (options.client !== undefined) return options.client;

  throw new ScriptError(
    "Specify --client <id> or --master.",
    EXIT_CODE.missingScope,
    options
  );
}

function formatScope(scope: TargetScope): string {
  return scope === null ? "master" : `client "${scope}"`;
}

function formatTarget(scope: TargetScope, username: string): string {
  return scope === null
    ? `master admin "${username}"`
    : `admin "${username}" for "${scope}"`;
}

async function requireClient(clientId: string): Promise<Client> {
  const client = await AdminRepository.getClientById(clientId);
  if (client === null) {
    throw new ScriptError(`No client "${clientId}"`, EXIT_CODE.clientNotFound, {
      clientId,
    });
  }
  return client;
}

async function assertScopeAvailable(scope: TargetScope): Promise<void> {
  if (scope === null) {
    const existing = await AdminRepository.getActiveMaster();
    if (existing !== null) {
      throw new ScriptError(
        `A master admin ("${existing.username}") already exists. Edit or delete it first.`,
        EXIT_CODE.masterAlreadyExists,
        { existingUsername: existing.username }
      );
    }
    return;
  }

  const existing = await AdminRepository.getActiveByClientId(scope);
  if (existing !== null) {
    throw new ScriptError(
      `Client "${scope}" already has an admin ("${existing.username}"). Edit or delete it first.`,
      EXIT_CODE.adminAlreadyExists,
      { clientId: scope, existingUsername: existing.username }
    );
  }
}

async function requireAdmin(scope: TargetScope): Promise<Admin> {
  if (scope !== null) {
    await requireClient(scope);
  }

  const admin =
    scope === null
      ? await AdminRepository.getActiveMaster()
      : await AdminRepository.getActiveByClientId(scope);

  if (admin === null) {
    throw new ScriptError(
      `No active admin for ${formatScope(scope)}`,
      EXIT_CODE.adminNotFound,
      { scope }
    );
  }

  return admin;
}

async function list(options: {
  client?: string;
  master?: boolean;
}): Promise<void> {
  const scope =
    options.master === undefined && options.client === undefined
      ? undefined
      : parseTargetScope(options);

  if (scope !== undefined && scope !== null) {
    await requireClient(scope);
  }

  const rows = await AdminRepository.getAll(scope);
  if (rows.length === 0) {
    console.log(
      "No admins found. Create one with: create <username> <password> (--master | --client <id>)"
    );
    return;
  }

  console.table(
    rows.map((row) => ({
      id: row.id,
      scope: row.clientId ?? "master",
      username: row.username,
      language: row.language,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }))
  );
}

async function create(
  rawUsername: string,
  rawPassword: string,
  options: { client?: string; master?: boolean; language?: string }
): Promise<void> {
  const scope = parseTargetScope(options);
  const username = Validate.username(rawUsername);
  const password = Validate.password(rawPassword, username);
  const language =
    options.language !== undefined
      ? Validate.language(options.language)
      : LANGUAGES[0];

  if (scope !== null) {
    await requireClient(scope);
  }
  await assertScopeAvailable(scope);

  const passwordHash = await hashPassword(password);
  const created = await AdminRepository.insert({
    clientId: scope,
    username,
    passwordHash,
    language,
  });

  console.log(
    `Created ${formatTarget(scope, created.username)} (id: ${created.id}, language: ${created.language})`
  );
}

async function edit(options: {
  client?: string;
  master?: boolean;
  username?: string;
  password?: string;
  language?: string;
}): Promise<void> {
  const scope = parseTargetScope(options);
  const newUsername =
    options.username !== undefined
      ? Validate.username(options.username)
      : undefined;
  const language =
    options.language !== undefined
      ? Validate.language(options.language)
      : undefined;

  const current = await requireAdmin(scope);
  const nextUsername = newUsername ?? current.username;
  const password =
    options.password !== undefined
      ? Validate.password(options.password, nextUsername)
      : undefined;

  if (
    password === undefined &&
    nextUsername !== current.username &&
    (await verifyPassword(nextUsername, current.passwordHash))
  ) {
    throw new ScriptError(
      "Password cannot be the same as the username.",
      EXIT_CODE.invalidPassword,
      { username: nextUsername }
    );
  }

  const passwordHash =
    password !== undefined ? await hashPassword(password) : undefined;

  await AdminRepository.update(current.id, {
    username: newUsername,
    passwordHash,
    language,
  });

  console.log(
    `Updated ${formatTarget(scope, nextUsername)} (id: ${current.id}, language: ${language ?? current.language})`
  );
}

async function remove(options: {
  client?: string;
  master?: boolean;
}): Promise<void> {
  const scope = parseTargetScope(options);
  const current = await requireAdmin(scope);

  await AdminRepository.softDelete(current.id);
  console.log(
    `Deleted ${formatTarget(scope, current.username)} (id: ${current.id})`
  );
}

async function main(): Promise<number> {
  const { command, positionals, values } = parseCliCommand(COMMANDS, EXIT_CODE);

  switch (command) {
    case "help": {
      console.log(USAGE);
      return EXIT_CODE.success;
    }

    case "list": {
      const client = values["client"] as string | undefined;
      const master = values["master"] as boolean | undefined;

      await list({ client, master });
      return EXIT_CODE.success;
    }

    case "create": {
      const [username, password] = positionals;
      const client = values["client"] as string | undefined;
      const master = values["master"] as boolean | undefined;
      const language = values["language"] as string | undefined;

      await create(username, password, { client, master, language });
      return EXIT_CODE.success;
    }

    case "edit": {
      const client = values["client"] as string | undefined;
      const master = values["master"] as boolean | undefined;
      const username = values["username"] as string | undefined;
      const password = values["password"] as string | undefined;
      const language = values["language"] as string | undefined;

      if (
        username === undefined &&
        password === undefined &&
        language === undefined
      ) {
        throw new ScriptError(
          "edit needs at least one option: --username, --password, or --language",
          EXIT_CODE.editWithoutOptions,
          { client, master }
        );
      }

      await edit({ client, master, username, password, language });
      return EXIT_CODE.success;
    }

    case "delete": {
      if (!values.yes) {
        throw new ScriptError(
          "delete requires confirmation. Add --yes to confirm.",
          EXIT_CODE.deleteWithoutConfirmation,
          values
        );
      }

      const client = values["client"] as string | undefined;
      const master = values["master"] as boolean | undefined;

      await remove({ client, master });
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
