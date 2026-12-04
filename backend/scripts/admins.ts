import { parseArgs } from "node:util";
import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../data/db.ts";
import {
  ADMIN_LIMITS,
  adminUsers,
  CLIENT_LIMITS,
  clients,
  LANGUAGES,
} from "../data/schema.ts";
import {
  adminPasswordSchema,
  adminUsernameSchema,
} from "../features/admin/dtos/admin-write-dto.ts";
import { PasswordHasher } from "../features/admin/service.ts";
import { ScriptError } from "./util/error-shape.ts";

const USAGE = `Usage: npm run admins -- <command> [arguments] [options]

Commands:
  help
  list [scope]                           Show active admins (all, --master, or --client <slug>)
  create <username> <password> <scope>   Create an admin (--master or --client <slug>)
  edit <username> <scope> [options]      Change an admin. At least one edit option is required
  delete <username> <scope> --yes        Delete an admin (revokes access and frees username/slot)

Scope options (mutually exclusive):
  --master                               Target the master admin (full access to all clients)
  --client <slug>                        Target an admin scoped to a specific client slug

Options for create / edit:
  --language <en|ar>                     Preferred UI language (default "en" on create)

Additional options for edit:
  --username <new-username>              New username
  --password <new-password>              New password

Options for delete:
  --yes                                  Required. Confirms deleting the admin

Quote values that contain spaces or special characters.`;

const EXIT_CODE = {
  success: 0,
  invalidOptions: 1,
  noCommand: 2,
  unknownCommand: 3,
  wrongArguments: 4,
  missingScope: 5,
  invalidScope: 6,
  editWithoutOptions: 7,
  deleteWithoutConfirmation: 8,
  invalidUsername: 9,
  invalidPassword: 10,
  invalidLanguage: 11,
  clientNotFound: 12,
  adminNotFound: 13,
  duplicateUsername: 14,
  masterAlreadyExists: 15,
  unexpectedError: 16,
} as const;

const Command = {
  help: "help",
  list: "list",
  create: "create",
  edit: "edit",
  delete: "delete",
} as const;

type Command = (typeof Command)[keyof typeof Command];
type TargetScope = string | null; // null = master admin

class Validate {
  static languageSchema = z.enum(LANGUAGES);

  static username(raw: string): string {
    const result = adminUsernameSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid username "${raw}". Use ${ADMIN_LIMITS.username.min}–${ADMIN_LIMITS.username.max} letters, digits, ".", "_", or "-".`,
        EXIT_CODE.invalidUsername
      );
    }
    return result.data;
  }

  static password(raw: string, username: string): string {
    const result = adminPasswordSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid password. Use ${ADMIN_LIMITS.password.min}–${ADMIN_LIMITS.password.max} characters.`,
        EXIT_CODE.invalidPassword
      );
    }
    if (result.data.toLowerCase() === username.toLowerCase()) {
      throw new ScriptError(
        "Password cannot be the same as the username.",
        EXIT_CODE.invalidPassword
      );
    }
    return result.data;
  }

  static language(raw: string): (typeof LANGUAGES)[number] {
    const result = Validate.languageSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid --language "${raw}". Use one of: ${LANGUAGES.join(", ")}.`,
        EXIT_CODE.invalidLanguage
      );
    }
    return result.data;
  }
}

function parseTargetScope(options: {
  client?: string;
  master?: boolean;
}): TargetScope {
  if (options.master && options.client !== undefined) {
    throw new ScriptError(
      "Use either --client <slug> or --master, not both.",
      EXIT_CODE.invalidScope
    );
  }
  if (options.master) return null;
  if (options.client !== undefined) {
    if (
      (CLIENT_LIMITS.slug.reserved as readonly string[]).includes(
        options.client
      )
    ) {
      throw new ScriptError(
        `Slug "${options.client}" is reserved. Use --master to target the master admin.`,
        EXIT_CODE.invalidScope
      );
    }
    return options.client;
  }

  throw new ScriptError(
    "Specify --client <slug> or --master.",
    EXIT_CODE.missingScope
  );
}

function tenantFilter(scope: TargetScope) {
  return scope === null
    ? isNull(adminUsers.clientSlug)
    : eq(adminUsers.clientSlug, scope);
}

function formatTarget(scope: TargetScope, username: string): string {
  return scope === null
    ? `master admin "${username}"`
    : `admin "${username}" for "${scope}"`;
}

async function assertClientExists(slug: string): Promise<void> {
  const [client] = await db
    .select({ slug: clients.slug })
    .from(clients)
    .where(eq(clients.slug, slug))
    .limit(1);

  if (!client) {
    throw new ScriptError(`No client "${slug}"`, EXIT_CODE.clientNotFound);
  }
}

async function assertUsernameAvailable(
  scope: TargetScope,
  username: string,
  excludeId?: number
): Promise<void> {
  const [taken] = await db
    .select({ id: adminUsers.id, clientSlug: adminUsers.clientSlug })
    .from(adminUsers)
    .where(
      and(
        tenantFilter(scope),
        eq(adminUsers.username, username),
        excludeId !== undefined ? ne(adminUsers.id, excludeId) : undefined,
        isNull(adminUsers.deletedAt)
      )
    )
    .limit(1);

  if (taken) {
    const owner =
      taken.clientSlug === null
        ? "the master admin"
        : `client "${taken.clientSlug}"`;
    throw new ScriptError(
      `Username "${username}" is already taken by ${owner}`,
      EXIT_CODE.duplicateUsername
    );
  }
}

async function list(options: {
  client?: string;
  master?: boolean;
}): Promise<void> {
  if (options.master && options.client !== undefined) {
    throw new ScriptError(
      "Use either --client <slug> or --master, not both.",
      EXIT_CODE.invalidScope
    );
  }

  let scopeFilter;
  if (options.master) {
    scopeFilter = isNull(adminUsers.clientSlug);
  } else if (options.client !== undefined) {
    if (
      (CLIENT_LIMITS.slug.reserved as readonly string[]).includes(
        options.client
      )
    ) {
      throw new ScriptError(
        `Slug "${options.client}" is reserved. Use --master to target the master admin.`,
        EXIT_CODE.invalidScope
      );
    }
    await assertClientExists(options.client);
    scopeFilter = eq(adminUsers.clientSlug, options.client);
  }

  const rows = await db
    .select({
      id: adminUsers.id,
      clientSlug: adminUsers.clientSlug,
      username: adminUsers.username,
      language: adminUsers.language,
    })
    .from(adminUsers)
    .where(and(scopeFilter, isNull(adminUsers.deletedAt)))
    .orderBy(
      sql`${adminUsers.clientSlug} IS NOT NULL ASC`,
      asc(adminUsers.clientSlug),
      asc(adminUsers.username)
    );

  if (rows.length === 0) {
    console.log(
      "No admins found. Create one with: create <username> <password> (--master | --client <slug>)"
    );
    return;
  }

  console.table(
    rows.map((row) => ({
      id: row.id,
      scope: row.clientSlug ?? "master",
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
    options.language !== undefined ? Validate.language(options.language) : "en";

  if (scope !== null) {
    await assertClientExists(scope);
  } else {
    const [existingMaster] = await db
      .select({ username: adminUsers.username })
      .from(adminUsers)
      .where(and(isNull(adminUsers.clientSlug), isNull(adminUsers.deletedAt)))
      .limit(1);

    if (existingMaster) {
      throw new ScriptError(
        `A master admin ("${existingMaster.username}") already exists. Edit or delete it first.`,
        EXIT_CODE.masterAlreadyExists
      );
    }
  }

  await assertUsernameAvailable(scope, username);

  const passwordHash = await PasswordHasher.hash(password);
  await db.insert(adminUsers).values({
    clientSlug: scope,
    username,
    passwordHash,
    language,
  });

  console.log(`Created ${formatTarget(scope, username)}`);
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
  const lookupUsername = rawUsername.trim().toLowerCase();

  if (scope !== null) {
    await assertClientExists(scope);
  }

  const [current] = await db
    .select()
    .from(adminUsers)
    .where(
      and(
        tenantFilter(scope),
        eq(adminUsers.username, lookupUsername),
        isNull(adminUsers.deletedAt)
      )
    )
    .limit(1);

  if (!current) {
    throw new ScriptError(
      `No ${formatTarget(scope, lookupUsername)}`,
      EXIT_CODE.adminNotFound
    );
  }

  const nextUsername =
    options.username !== undefined
      ? Validate.username(options.username)
      : current.username;
  const password =
    options.password !== undefined
      ? Validate.password(options.password, nextUsername)
      : undefined;
  const language =
    options.language !== undefined
      ? Validate.language(options.language)
      : undefined;

  if (nextUsername !== current.username) {
    await assertUsernameAvailable(scope, nextUsername, current.id);
  }

  const passwordHash =
    password !== undefined ? await PasswordHasher.hash(password) : undefined;

  await db
    .update(adminUsers)
    .set({
      username: options.username !== undefined ? nextUsername : undefined,
      passwordHash,
      language,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(adminUsers.id, current.id),
        tenantFilter(scope),
        isNull(adminUsers.deletedAt)
      )
    );

  console.log(`Updated ${formatTarget(scope, nextUsername)}`);
}

async function remove(
  rawUsername: string,
  options: { client?: string; master?: boolean }
): Promise<void> {
  const scope = parseTargetScope(options);
  const lookupUsername = rawUsername.trim().toLowerCase();

  if (scope !== null) {
    await assertClientExists(scope);
  }

  const [current] = await db
    .select()
    .from(adminUsers)
    .where(
      and(
        tenantFilter(scope),
        eq(adminUsers.username, lookupUsername),
        isNull(adminUsers.deletedAt)
      )
    )
    .limit(1);

  if (!current) {
    throw new ScriptError(
      `No ${formatTarget(scope, lookupUsername)}`,
      EXIT_CODE.adminNotFound
    );
  }

  const now = new Date();
  await db
    .update(adminUsers)
    .set({ deletedAt: now, updatedAt: now })
    .where(
      and(
        eq(adminUsers.id, current.id),
        tenantFilter(scope),
        isNull(adminUsers.deletedAt)
      )
    );

  console.log(`Deleted ${formatTarget(scope, current.username)}`);
}

async function main(): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        client: { type: "string" },
        master: { type: "boolean" },
        username: { type: "string" },
        password: { type: "string" },
        language: { type: "string" },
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

  if (command === Command.help && args.length === 0) {
    console.log(USAGE);
    return EXIT_CODE.success;
  }

  if (command === Command.list && args.length === 0) {
    await list(values);
    return EXIT_CODE.success;
  }

  if (command === Command.create && args.length === 2) {
    await create(args[0], args[1], values);
    return EXIT_CODE.success;
  }

  if (command === Command.edit && args.length === 1) {
    if (
      values.username === undefined &&
      values.password === undefined &&
      values.language === undefined
    ) {
      console.error(
        `edit needs at least one option: --username, --password, or --language\n\n${USAGE}`
      );
      return EXIT_CODE.editWithoutOptions;
    }
    await edit(args[0], values);
    return EXIT_CODE.success;
  }

  if (command === Command.delete && args.length === 1) {
    if (!values.yes) {
      console.error(
        `delete requires confirmation. Add --yes to confirm.\n\n${USAGE}`
      );
      return EXIT_CODE.deleteWithoutConfirmation;
    }
    await remove(args[0], values);
    return EXIT_CODE.success;
  }

  if (!command) {
    console.error(`No command given\n\n${USAGE}`);
    return EXIT_CODE.noCommand;
  }

  if (
    command !== Command.help &&
    command !== Command.list &&
    command !== Command.create &&
    command !== Command.edit &&
    command !== Command.delete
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
  })
  .finally(() => db.$client.end());
