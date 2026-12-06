import { and, asc, DrizzleQueryError, eq, isNull, sql } from "drizzle-orm";
import pg from "pg";
import { z } from "zod";
import { db } from "../db.ts";
import {
  adminPasswordSchema,
  adminUsernameSchema,
} from "../features/admin/dtos/admin-write-dto.ts";
import { PasswordHasher } from "../features/admin/service.ts";
import {
  ADMIN_LIMITS,
  adminUsers,
  clients,
  LANGUAGES,
} from "../schema/_index.ts";
import { parseCliCommand, type CommandSpec } from "./util/cli-args.ts";
import { ScriptError } from "./util/error-shape.ts";

const USAGE = `npm run admins -- <command>

Commands:
  help
  list [options]                          Show active admins (all, master only, or one client)
  create <username> <password> [options]  Create an active admin
  edit <username> [options]               Change an admin. At least one edit option is required
  delete <username> [options]             Soft-delete an admin and revoke access

Options for scope (mutually exclusive; optional for list, required otherwise):
  --master                   Target the master admin (access to all clients)
  --client <id>              Target an admin for a specific client ID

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
    args: 1,
    options: {
      client: { type: "string" },
      master: { type: "boolean" },
      username: { type: "string" },
      password: { type: "string" },
      language: { type: "string" },
    },
  },
  delete: {
    args: 1,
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
  duplicateUsername: 210,
  masterAlreadyExists: 211,
  unexpectedError: 301,
} as const;

const PG_UNIQUE_VIOLATION = "23505";
const MASTER_UNIQUE_INDEX = "ix_admin_users_single_master_active";

type AdminRow = typeof adminUsers.$inferSelect;
type Language = (typeof LANGUAGES)[number];
type TargetScope = string | null;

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
  static async clientExists(clientId: string): Promise<boolean> {
    const [row] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);

    return row !== undefined;
  }

  static async list(
    scope?: TargetScope
  ): Promise<
    {
      id: number;
      username: string;
      language: string;
      clientId: string | null;
    }[]
  > {
    return db
      .select({
        id: adminUsers.id,
        username: adminUsers.username,
        language: adminUsers.language,
        clientId: adminUsers.clientId,
      })
      .from(adminUsers)
      .where(
        and(
          scope !== undefined ? AdminRepository.scopeFilter(scope) : undefined,
          isNull(adminUsers.deletedAt)
        )
      )
      .orderBy(
        sql`${adminUsers.clientId} IS NOT NULL ASC`,
        asc(adminUsers.clientId),
        asc(adminUsers.username)
      );
  }

  static async getActiveMaster(): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(and(isNull(adminUsers.clientId), isNull(adminUsers.deletedAt)))
      .limit(1);

    return row ?? null;
  }

  static async getActiveByScopeAndUsername(
    scope: TargetScope,
    username: string
  ): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(
        and(
          AdminRepository.scopeFilter(scope),
          eq(adminUsers.username, username),
          isNull(adminUsers.deletedAt)
        )
      )
      .limit(1);

    return row ?? null;
  }

  static async insert(values: {
    clientId: TargetScope;
    username: string;
    passwordHash: string;
    language: Language;
  }): Promise<AdminRow> {
    const [row] = await db.insert(adminUsers).values(values).returning();
    return row;
  }

  static async updateById(
    id: number,
    patch: {
      username?: string;
      passwordHash?: string;
      language?: Language;
    }
  ): Promise<AdminRow | null> {
    const [row] = await db
      .update(adminUsers)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(adminUsers.id, id), isNull(adminUsers.deletedAt)))
      .returning();

    return row ?? null;
  }

  static async softDeleteById(id: number): Promise<void> {
    const now = new Date();
    await db
      .update(adminUsers)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(adminUsers.id, id), isNull(adminUsers.deletedAt)));
  }

  private static scopeFilter(scope: TargetScope) {
    return scope === null
      ? isNull(adminUsers.clientId)
      : eq(adminUsers.clientId, scope);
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

function formatTarget(scope: TargetScope, username: string): string {
  return scope === null
    ? `master admin "${username}"`
    : `admin "${username}" for "${scope}"`;
}

async function assertClientExists(clientId: string): Promise<void> {
  if (!(await AdminRepository.clientExists(clientId))) {
    throw new ScriptError(`No client "${clientId}"`, EXIT_CODE.clientNotFound, {
      clientId,
    });
  }
}

async function assertUsernameAvailable(
  clientId: string,
  username: string
): Promise<void> {
  const existing = await AdminRepository.getActiveByScopeAndUsername(
    clientId,
    username
  );
  if (existing) {
    throw new ScriptError(
      `Username "${username}" is already taken in client "${clientId}"`,
      EXIT_CODE.duplicateUsername,
      { clientId, username }
    );
  }
}

async function requireAdmin(
  scope: TargetScope,
  rawUsername: string
): Promise<AdminRow> {
  const username = rawUsername.trim().toLowerCase();
  if (scope !== null) {
    await assertClientExists(scope);
  }

  const admin = await AdminRepository.getActiveByScopeAndUsername(
    scope,
    username
  );
  if (!admin) {
    throw new ScriptError(
      `No ${formatTarget(scope, username)}`,
      EXIT_CODE.adminNotFound,
      { scope, username }
    );
  }

  return admin;
}

function rethrowUniqueViolation(
  error: unknown,
  scope: TargetScope,
  username: string
): never {
  const pgError = error instanceof DrizzleQueryError ? error.cause : error;
  if (
    pgError instanceof pg.DatabaseError &&
    pgError.code === PG_UNIQUE_VIOLATION
  ) {
    if (pgError.constraint === MASTER_UNIQUE_INDEX) {
      throw new ScriptError(
        "A master admin already exists. Edit or delete it first.",
        EXIT_CODE.masterAlreadyExists,
        error
      );
    }
    if (scope !== null) {
      throw new ScriptError(
        `Username "${username}" is already taken in client "${scope}"`,
        EXIT_CODE.duplicateUsername,
        error
      );
    }
  }
  throw error;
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
    await assertClientExists(scope);
  }

  const rows = await AdminRepository.list(scope);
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
    await assertClientExists(scope);
    await assertUsernameAvailable(scope, username);
  } else {
    const existingMaster = await AdminRepository.getActiveMaster();
    if (existingMaster) {
      throw new ScriptError(
        `A master admin ("${existingMaster.username}") already exists. Edit or delete it first.`,
        EXIT_CODE.masterAlreadyExists,
        { existingUsername: existingMaster.username }
      );
    }
  }

  const passwordHash = await PasswordHasher.hash(password);
  let created: AdminRow;
  try {
    created = await AdminRepository.insert({
      clientId: scope,
      username,
      passwordHash,
      language,
    });
  } catch (error) {
    rethrowUniqueViolation(error, scope, username);
  }

  console.log(
    `Created ${formatTarget(scope, created.username)} (id: ${created.id}, language: ${created.language})`
  );
}

async function edit(
  rawUsername: string,
  options: {
    client?: string;
    master?: boolean;
    username?: string;
    password?: string;
    language?: string;
  }
): Promise<void> {
  const scope = parseTargetScope(options);
  const newUsername =
    options.username !== undefined
      ? Validate.username(options.username)
      : undefined;
  const language =
    options.language !== undefined
      ? Validate.language(options.language)
      : undefined;

  const current = await requireAdmin(scope, rawUsername);
  const nextUsername = newUsername ?? current.username;
  const password =
    options.password !== undefined
      ? Validate.password(options.password, nextUsername)
      : undefined;

  if (
    password === undefined &&
    nextUsername !== current.username &&
    (await PasswordHasher.verify(nextUsername, current.passwordHash))
  ) {
    throw new ScriptError(
      "Password cannot be the same as the username.",
      EXIT_CODE.invalidPassword,
      { username: nextUsername }
    );
  }

  if (scope !== null && nextUsername !== current.username) {
    await assertUsernameAvailable(scope, nextUsername);
  }

  const passwordHash =
    password !== undefined ? await PasswordHasher.hash(password) : undefined;

  let updated: AdminRow | null;
  try {
    updated = await AdminRepository.updateById(current.id, {
      username: newUsername,
      passwordHash,
      language,
    });
  } catch (error) {
    rethrowUniqueViolation(error, scope, nextUsername);
  }

  const row = updated ?? current;
  console.log(
    `Updated ${formatTarget(scope, row.username)} (id: ${row.id}, language: ${row.language})`
  );
}

async function remove(
  rawUsername: string,
  options: { client?: string; master?: boolean }
): Promise<void> {
  const scope = parseTargetScope(options);
  const current = await requireAdmin(scope, rawUsername);

  await AdminRepository.softDeleteById(current.id);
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
      const [rawUsername] = positionals;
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
          { username: rawUsername }
        );
      }

      await edit(rawUsername, { client, master, username, password, language });
      return EXIT_CODE.success;
    }

    case "delete": {
      const [username] = positionals;
      if (!values.yes) {
        throw new ScriptError(
          "delete requires confirmation. Add --yes to confirm.",
          EXIT_CODE.deleteWithoutConfirmation,
          { username }
        );
      }

      const client = values["client"] as string | undefined;
      const master = values["master"] as boolean | undefined;

      await remove(username, { client, master });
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
