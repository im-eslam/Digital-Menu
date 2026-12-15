import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  adminPasswordSchema,
  adminUsernameSchema,
} from "../features/admin/dtos/admin-write-dto.ts";
import { hashPassword } from "../features/admin/password.ts";
import { db } from "../lib/db.ts";
import {
  ADMIN_LIMITS,
  ADMIN_PERMISSIONS,
  ALL_ADMIN_PERMISSIONS,
  admins,
  clients,
  LANGUAGES,
} from "../schema/_index.ts";
import { parseCliCommand, type CommandSpec } from "./lib/cli-args.ts";
import { ScriptError } from "./lib/error-shape.ts";

type Admin = typeof admins.$inferSelect;
type Client = typeof clients.$inferSelect;
type Language = (typeof LANGUAGES)[number];
type PermissionName = keyof typeof ADMIN_PERMISSIONS;

const PERMISSION_NAMES = Object.keys(ADMIN_PERMISSIONS) as PermissionName[];

const USAGE = `npm run script:admins -- <command>

Commands:
  help
  list [options]                                   Show admins (all, master only, or one client)
  create <username> <password> [options]           Create an admin
  edit [options]                                   Change an admin. At least one edit option is required
  set-permissions <username> <perms> --client <id> Set a tenant admin's permissions
  delete [options]                                 Permanently delete an admin and revoke access

Options for scope:
  --master                   Target the master admin
  --client <id>              Target the admin for a specific client ID

Options for create:
  --language <en|ar>         Preferred UI language (default "en")

Options for edit:
  --username <new-username>  New username
  --password <new-password>  New password
  --language <en|ar>         New preferred UI language

Options for set-permissions (<perms>):
  Comma-separated names (${PERMISSION_NAMES.join(", ")}), "all", "none",
  or an integer bitmask (0–${ALL_ADMIN_PERMISSIONS}). Tenant admins only (not --master).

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
  invalidPermissions: 212,
  masterPermissionsNotAllowed: 213,
  unexpectedError: 255,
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

  static password(raw: string): string {
    const result = adminPasswordSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid password. Use ${ADMIN_LIMITS.password.min}–${ADMIN_LIMITS.password.max} characters.`,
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
        `Invalid permissions "${raw}". Use comma-separated names (${PERMISSION_NAMES.join(", ")}), "all", "none", or an integer bitmask (0–${ALL_ADMIN_PERMISSIONS}).`,
        EXIT_CODE.invalidPermissions,
        { value: raw }
      );
    }

    if (/^\d+$/.test(trimmed)) {
      const mask = Number(trimmed);
      if (
        !Number.isSafeInteger(mask) ||
        mask < 0 ||
        mask > ALL_ADMIN_PERMISSIONS
      ) {
        throw new ScriptError(
          `Invalid permissions bitmask "${raw}". Must be an integer between 0 and ${ALL_ADMIN_PERMISSIONS}.`,
          EXIT_CODE.invalidPermissions,
          { value: raw, max: ALL_ADMIN_PERMISSIONS }
        );
      }
      return mask;
    }

    if (trimmed === "none") return 0;
    if (trimmed === "all") return ALL_ADMIN_PERMISSIONS;

    const parts = trimmed.split(",").map((part) => part.trim());
    let mask = 0;
    for (const part of parts) {
      if (!Object.hasOwn(ADMIN_PERMISSIONS, part)) {
        throw new ScriptError(
          `Unknown permission "${part}" in "${raw}". Valid permissions: ${PERMISSION_NAMES.join(", ")} (or "all", "none", or 0–${ALL_ADMIN_PERMISSIONS}).`,
          EXIT_CODE.invalidPermissions,
          { value: raw, invalid: part, valid: PERMISSION_NAMES }
        );
      }
      mask |= ADMIN_PERMISSIONS[part as PermissionName];
    }

    return mask;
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

  static async getAll(scope?: string | null): Promise<Admin[]> {
    return db
      .select()
      .from(admins)
      .where(
        scope !== undefined ? AdminRepository.scopeFilter(scope) : undefined
      )
      .orderBy(
        desc(admins.isMaster),
        asc(admins.clientId),
        asc(admins.username)
      );
  }

  static async getMaster(): Promise<Admin | null> {
    const [row] = await db
      .select()
      .from(admins)
      .where(eq(admins.isMaster, true))
      .limit(1);
    return row ?? null;
  }

  static async getByClientId(clientId: string): Promise<Admin | null> {
    const [row] = await db
      .select()
      .from(admins)
      .where(eq(admins.clientId, clientId))
      .limit(1);
    return row ?? null;
  }

  static async getByClientAndUsername(
    clientId: string,
    username: string
  ): Promise<Admin | null> {
    const [row] = await db
      .select()
      .from(admins)
      .where(and(eq(admins.clientId, clientId), eq(admins.username, username)))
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
      .where(eq(admins.id, id));
  }

  static async setPermissions(id: number, permissions: number): Promise<void> {
    await db
      .update(admins)
      .set({ permissions, updatedAt: new Date() })
      .where(eq(admins.id, id));
  }

  static async delete(id: number): Promise<void> {
    await db.delete(admins).where(eq(admins.id, id));
  }

  private static scopeFilter(scope: string | null) {
    return scope === null
      ? eq(admins.isMaster, true)
      : eq(admins.clientId, scope);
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
    ? `master admin "${username}"`
    : `admin "${username}" for "${scope}"`;
}

function formatPermissions(permissions: number): string {
  const names = PERMISSION_NAMES.filter(
    (name) => (permissions & ADMIN_PERMISSIONS[name]) !== 0
  );
  return names.length > 0 ? `${names.join(", ")} (${permissions})` : "none (0)";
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

async function assertScopeAvailable(scope: string | null): Promise<void> {
  if (scope === null) {
    const existing = await AdminRepository.getMaster();
    if (existing !== null) {
      throw new ScriptError(
        `A master admin ("${existing.username}") already exists. Edit or delete it first.`,
        EXIT_CODE.masterAlreadyExists,
        { existingUsername: existing.username }
      );
    }
    return;
  }

  const existing = await AdminRepository.getByClientId(scope);
  if (existing !== null) {
    throw new ScriptError(
      `Client "${scope}" already has an admin ("${existing.username}"). Edit or delete it first.`,
      EXIT_CODE.adminAlreadyExists,
      { clientId: scope, existingUsername: existing.username }
    );
  }
}

async function requireAdmin(scope: string | null): Promise<Admin> {
  if (scope !== null) {
    await requireClient(scope);
  }

  const admin =
    scope === null
      ? await AdminRepository.getMaster()
      : await AdminRepository.getByClientId(scope);

  if (admin === null) {
    throw new ScriptError(
      `No admin for ${formatScope(scope)}`,
      EXIT_CODE.adminNotFound,
      { scope }
    );
  }

  return admin;
}

async function requireTenantAdmin(
  clientId: string,
  username: string
): Promise<Admin> {
  await requireClient(clientId);

  const admin = await AdminRepository.getByClientAndUsername(
    clientId,
    username
  );
  if (admin === null) {
    throw new ScriptError(
      `No admin "${username}" for client "${clientId}"`,
      EXIT_CODE.adminNotFound,
      { clientId, username }
    );
  }
  if (admin.isMaster) {
    throw new ScriptError(
      "Cannot set permissions on the master admin; permissions only apply to tenant admins.",
      EXIT_CODE.masterPermissionsNotAllowed,
      { adminId: admin.id }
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
  await assertScopeAvailable(scope);

  const passwordHash = await hashPassword(password);
  const created = await AdminRepository.insert(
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
          permissions: ALL_ADMIN_PERMISSIONS,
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

  const current = await requireAdmin(scope);
  const nextUsername = newUsername ?? current.username;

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

async function setPermissions(
  rawUsername: string,
  rawPermissions: string,
  options: { client?: string; master?: boolean }
): Promise<void> {
  const scope = parseTargetScope(options);
  if (scope === null) {
    throw new ScriptError(
      "Cannot set permissions on the master admin; permissions only apply to tenant admins.",
      EXIT_CODE.masterPermissionsNotAllowed,
      options
    );
  }

  const username = Validate.username(rawUsername);
  const permissions = Validate.permissions(rawPermissions);
  const current = await requireTenantAdmin(scope, username);

  await AdminRepository.setPermissions(current.id, permissions);
  console.log(
    `Updated permissions for ${formatTarget(scope, current.username)} (id: ${current.id}, permissions: ${formatPermissions(permissions)})`
  );
}

async function remove(options: {
  client?: string;
  master?: boolean;
}): Promise<void> {
  const scope = parseTargetScope(options);
  const current = await requireAdmin(scope);

  await AdminRepository.delete(current.id);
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
