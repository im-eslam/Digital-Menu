import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  userPasswordSchema,
  userUsernameSchema,
} from "../features/users/dtos/user-write-dto.ts";
import { hashPassword } from "../features/users/password.ts";
import { db } from "../lib/db.ts";
import {
  ALL_USER_PERMISSIONS,
  LANGUAGES,
  USER_LIMITS,
  USER_PERMISSIONS,
  users,
} from "../schema/_index.ts";
import { getClientById, type Client } from "../repositories/clients.ts";
import { parseCliCommand, type CommandSpec } from "./lib/cli-args.ts";
import { ScriptError } from "./lib/error-shape.ts";

type User = typeof users.$inferSelect;
type Language = (typeof LANGUAGES)[number];
type PermissionName = keyof typeof USER_PERMISSIONS;

const PERMISSION_NAMES = Object.keys(USER_PERMISSIONS) as PermissionName[];
const PERMISSION_BY_LOWER = new Map<string, number>(
  PERMISSION_NAMES.map((name) => [name.toLowerCase(), USER_PERMISSIONS[name]])
);

const USAGE = `npm run script:users -- <command>

Commands:
  help
  list [options]                                   Show users (all, master only, or one client)
  create <username> <password> [options]           Create a user
  edit [options]                                   Change a user. At least one edit option is required
  set-permissions <username> <perms> --client <id> Set a tenant user's permissions
  delete [options]                                 Permanently delete a user and revoke access

Options for scope:
  --master                   Target the master user
  --client <id>              Target a client ID
  --user <username>          Target a specific tenant username (edit/delete; required if a client has multiple users)

Options for create:
  --language <en|ar>         Preferred UI language (default "en")

Options for edit:
  --username <new-username>  New username
  --password <new-password>  New password
  --language <en|ar>         New preferred UI language

Permissions for set-permissions (<perms>):
  Comma-separated names (${PERMISSION_NAMES.join(", ")}), "all", "none",
  or an integer bitmask (0–${ALL_USER_PERMISSIONS}). Tenant users only (not --master).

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
      user: { type: "string" },
      username: { type: "string" },
      password: { type: "string" },
      language: { type: "string" },
    },
  },
  "set-permissions": {
    args: 2,
    options: {
      client: { type: "string" },
      master: { type: "boolean" },
    },
  },
  delete: {
    args: 0,
    options: {
      client: { type: "string" },
      master: { type: "boolean" },
      user: { type: "string" },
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
  userNotFound: 209,
  userAlreadyExists: 210,
  masterAlreadyExists: 211,
  invalidPermissions: 212,
  masterPermissionsNotAllowed: 213,
  ambiguousUser: 214,
  unexpectedError: 255,
} as const;

class Validate {
  static languageSchema = z.enum(LANGUAGES);

  static username(raw: string): string {
    const result = userUsernameSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid username "${raw}". Start with a letter or digit, and use ${USER_LIMITS.username.min}–${USER_LIMITS.username.max} letters, digits, ".", "_", or "-".`,
        EXIT_CODE.invalidUsername,
        { value: raw, error: result.error }
      );
    }
    return result.data;
  }

  static password(raw: string): string {
    const result = userPasswordSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid password. Use ${USER_LIMITS.password.min}–${USER_LIMITS.password.max} characters.`,
        EXIT_CODE.invalidPassword,
        { error: result.error }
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

  static permissions(raw: string): number {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed.length === 0) {
      throw new ScriptError(
        `Invalid permissions "${raw}". Use comma-separated names (${PERMISSION_NAMES.join(", ")}), "all", "none", or an integer bitmask (0–${ALL_USER_PERMISSIONS}).`,
        EXIT_CODE.invalidPermissions,
        { value: raw }
      );
    }

    if (/^\d+$/.test(trimmed)) {
      const mask = Number(trimmed);
      if (
        !Number.isSafeInteger(mask) ||
        mask < 0 ||
        mask > ALL_USER_PERMISSIONS
      ) {
        throw new ScriptError(
          `Invalid permissions bitmask "${raw}". Must be an integer between 0 and ${ALL_USER_PERMISSIONS}.`,
          EXIT_CODE.invalidPermissions,
          { value: raw, max: ALL_USER_PERMISSIONS }
        );
      }
      return mask;
    }

    if (trimmed === "none") return 0;
    if (trimmed === "all") return ALL_USER_PERMISSIONS;

    const parts = trimmed.split(",").map((part) => part.trim());
    let mask = 0;
    for (const part of parts) {
      const bit = PERMISSION_BY_LOWER.get(part);
      if (bit === undefined) {
        throw new ScriptError(
          `Unknown permission "${part}" in "${raw}". Valid permissions: ${PERMISSION_NAMES.join(", ")} (or "all", "none", or 0–${ALL_USER_PERMISSIONS}).`,
          EXIT_CODE.invalidPermissions,
          { value: raw, invalid: part, valid: PERMISSION_NAMES }
        );
      }
      mask |= bit;
    }

    return mask;
  }
}

class UserRepository {
  static async getAll(scope?: string | null): Promise<User[]> {
    return db
      .select()
      .from(users)
      .where(
        scope !== undefined ? UserRepository.scopeFilter(scope) : undefined
      )
      .orderBy(desc(users.isMaster), asc(users.clientId), asc(users.username));
  }

  static async getMaster(): Promise<User | null> {
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.isMaster, true))
      .limit(1);
    return row ?? null;
  }

  static async getByClientAndUsername(
    clientId: string,
    username: string
  ): Promise<User | null> {
    const [row] = await db
      .select()
      .from(users)
      .where(and(eq(users.clientId, clientId), eq(users.username, username)))
      .limit(1);
    return row ?? null;
  }

  static async insert(values: {
    isMaster?: boolean;
    clientId: string | null;
    username: string;
    passwordHash: string;
    language: Language;
    permissions?: number;
  }): Promise<User> {
    const [row] = await db.insert(users).values(values).returning();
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
      .update(users)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(users.id, id));
  }

  static async setPermissions(id: number, permissions: number): Promise<void> {
    await db
      .update(users)
      .set({ permissions, updatedAt: new Date() })
      .where(eq(users.id, id));
  }

  static async delete(id: number): Promise<void> {
    await db.delete(users).where(eq(users.id, id));
  }

  private static scopeFilter(scope: string | null) {
    return scope === null
      ? eq(users.isMaster, true)
      : eq(users.clientId, scope);
  }
}

function parseTargetScope(options: {
  client?: string;
  master?: boolean;
}): string | null {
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

function formatScope(scope: string | null): string {
  return scope === null ? "master" : `client "${scope}"`;
}

function formatTarget(scope: string | null, username: string): string {
  return scope === null
    ? `master user "${username}"`
    : `user "${username}" for "${scope}"`;
}

function formatPermissions(permissions: number): string {
  const names = PERMISSION_NAMES.filter(
    (name) => (permissions & USER_PERMISSIONS[name]) !== 0
  );
  return names.length > 0 ? `${names.join(", ")} (${permissions})` : "none (0)";
}

async function requireClient(clientId: string): Promise<Client> {
  const client = await getClientById(clientId);
  if (client === null) {
    throw new ScriptError(`No client "${clientId}"`, EXIT_CODE.clientNotFound, {
      clientId,
    });
  }
  return client;
}

async function assertScopeAvailable(
  scope: string | null,
  username: string
): Promise<void> {
  if (scope === null) {
    const existing = await UserRepository.getMaster();
    if (existing !== null) {
      throw new ScriptError(
        `A master user ("${existing.username}") already exists. Edit or delete it first.`,
        EXIT_CODE.masterAlreadyExists,
        { existingUsername: existing.username }
      );
    }
    return;
  }

  const existing = await UserRepository.getByClientAndUsername(scope, username);
  if (existing !== null) {
    throw new ScriptError(
      `Client "${scope}" already has a user named "${username}".`,
      EXIT_CODE.userAlreadyExists,
      { clientId: scope, username }
    );
  }
}

async function requireUser(
  scope: string | null,
  rawTargetUsername?: string
): Promise<User> {
  if (scope === null) {
    if (rawTargetUsername !== undefined) {
      throw new ScriptError(
        "Do not pass --user with --master; there is only one master user.",
        EXIT_CODE.invalidScope,
        { user: rawTargetUsername }
      );
    }

    const master = await UserRepository.getMaster();
    if (master === null) {
      throw new ScriptError(
        `No user for ${formatScope(scope)}`,
        EXIT_CODE.userNotFound,
        { scope }
      );
    }
    return master;
  }

  await requireClient(scope);

  if (rawTargetUsername !== undefined) {
    const targetUsername = Validate.username(rawTargetUsername);
    const user = await UserRepository.getByClientAndUsername(
      scope,
      targetUsername
    );
    if (user === null) {
      throw new ScriptError(
        `No user "${targetUsername}" for client "${scope}"`,
        EXIT_CODE.userNotFound,
        { clientId: scope, username: targetUsername }
      );
    }
    return user;
  }

  const rows = await UserRepository.getAll(scope);
  if (rows.length === 0) {
    throw new ScriptError(
      `No user for ${formatScope(scope)}`,
      EXIT_CODE.userNotFound,
      { scope }
    );
  }
  if (rows.length > 1) {
    const usernames = rows.map((row) => row.username);
    throw new ScriptError(
      `Client "${scope}" has multiple users (${usernames.join(", ")}). Specify one with --user <username>.`,
      EXIT_CODE.ambiguousUser,
      { clientId: scope, usernames }
    );
  }

  return rows[0];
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

  const rows = await UserRepository.getAll(scope);
  if (rows.length === 0) {
    console.log(
      "No users found. Create one with: create <username> <password> (--master | --client <id>)"
    );
    return;
  }

  console.table(
    rows.map((row) => ({
      id: row.id,
      scope: row.isMaster ? "master" : row.clientId,
      username: row.username,
      language: row.language,
      permissions: row.isMaster ? "—" : formatPermissions(row.permissions),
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
  const password = Validate.password(rawPassword);
  const language =
    options.language !== undefined
      ? Validate.language(options.language)
      : LANGUAGES[0];

  if (scope !== null) {
    await requireClient(scope);
  }
  await assertScopeAvailable(scope, username);

  const passwordHash = await hashPassword(password);
  const created = await UserRepository.insert(
    scope === null
      ? {
          isMaster: true,
          clientId: null,
          username,
          passwordHash,
          language,
        }
      : {
          isMaster: false,
          clientId: scope,
          username,
          passwordHash,
          language,
          permissions: ALL_USER_PERMISSIONS,
        }
  );

  const details = created.isMaster
    ? `id: ${created.id}, language: ${created.language}`
    : `id: ${created.id}, language: ${created.language}, permissions: ${formatPermissions(created.permissions)}`;
  console.log(`Created ${formatTarget(scope, created.username)} (${details})`);
}

async function edit(options: {
  client?: string;
  master?: boolean;
  user?: string;
  username?: string;
  password?: string;
  language?: string;
}): Promise<void> {
  const scope = parseTargetScope(options);
  const newUsername =
    options.username !== undefined
      ? Validate.username(options.username)
      : undefined;
  const password =
    options.password !== undefined
      ? Validate.password(options.password)
      : undefined;
  const language =
    options.language !== undefined
      ? Validate.language(options.language)
      : undefined;

  const current = await requireUser(scope, options.user);
  const nextUsername = newUsername ?? current.username;

  if (
    scope !== null &&
    newUsername !== undefined &&
    newUsername !== current.username
  ) {
    await assertScopeAvailable(scope, newUsername);
  }

  const passwordHash =
    password !== undefined ? await hashPassword(password) : undefined;

  await UserRepository.update(current.id, {
    username: newUsername,
    passwordHash,
    language,
  });

  console.log(
    `Updated ${formatTarget(scope, nextUsername)} (id: ${current.id}, language: ${language ?? current.language})`
  );
}

async function setPermissions(
  rawUsername: string,
  rawPermissions: string,
  options: { client?: string; master?: boolean }
): Promise<void> {
  const scope = parseTargetScope(options);
  if (scope === null) {
    throw new ScriptError(
      "Cannot set permissions on the master user; permissions only apply to tenant users.",
      EXIT_CODE.masterPermissionsNotAllowed,
      options
    );
  }

  const username = Validate.username(rawUsername);
  const permissions = Validate.permissions(rawPermissions);
  const current = await requireUser(scope, username);

  await UserRepository.setPermissions(current.id, permissions);
  console.log(
    `Updated permissions for ${formatTarget(scope, current.username)} (id: ${current.id}, permissions: ${formatPermissions(permissions)})`
  );
}

async function remove(options: {
  client?: string;
  master?: boolean;
  user?: string;
}): Promise<void> {
  const scope = parseTargetScope(options);
  const current = await requireUser(scope, options.user);

  await UserRepository.delete(current.id);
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
      const user = values["user"] as string | undefined;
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

      await edit({ client, master, user, username, password, language });
      return EXIT_CODE.success;
    }

    case "set-permissions": {
      const [username, permissions] = positionals;
      const client = values["client"] as string | undefined;
      const master = values["master"] as boolean | undefined;

      await setPermissions(username, permissions, { client, master });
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
      const user = values["user"] as string | undefined;

      await remove({ client, master, user });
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
