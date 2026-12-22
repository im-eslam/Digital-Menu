import { z } from "zod";
import { Outcome } from "../common/returns.ts";
import { db } from "../lib/db.ts";
import { hashPassword } from "../lib/password.ts";
import type { Client } from "../models/clients.ts";
import {
  ALL_USER_PERMISSIONS,
  LANGUAGES,
  USER_LIMITS,
  USER_PERMISSIONS,
  type User,
} from "../models/users.ts";
import { ClientRepository } from "../repositories/clients.ts";
import { UserRepository } from "../repositories/users.ts";
import {
  userPasswordSchema,
  userUsernameSchema,
} from "../routes/users/dtos/user-write-dto.ts";
import {
  parseCliCommand,
  type CliFailureReason,
  type CommandSpec,
} from "./lib/cli-args.ts";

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

type UsersFailureReason =
  | CliFailureReason
  | "missing_scope"
  | "invalid_scope"
  | "edit_without_options"
  | "delete_without_confirmation"
  | "invalid_username"
  | "invalid_password"
  | "invalid_language"
  | "client_not_found"
  | "user_not_found"
  | "user_already_exists"
  | "master_already_exists"
  | "invalid_permissions"
  | "master_permissions_not_allowed"
  | "ambiguous_user";

const SUCCESS = 0;
const UNEXPECTED_ERROR = 255;
const EXIT_CODE: Record<UsersFailureReason, number> = {
  no_command: 101,
  invalid_options: 102,
  unknown_command: 103,
  wrong_arguments: 104,
  missing_scope: 201,
  invalid_scope: 202,
  edit_without_options: 203,
  delete_without_confirmation: 204,
  invalid_username: 205,
  invalid_password: 206,
  invalid_language: 207,
  client_not_found: 208,
  user_not_found: 209,
  user_already_exists: 210,
  master_already_exists: 211,
  invalid_permissions: 212,
  master_permissions_not_allowed: 213,
  ambiguous_user: 214,
};

class Validate {
  static languageSchema = z.enum(LANGUAGES);

  static username(raw: string): Outcome<string, UsersFailureReason> {
    const result = userUsernameSchema.safeParse(raw);
    if (!result.success) {
      return Outcome.fail(
        "invalid_username",
        `Invalid username "${raw}". Start with a letter or digit, and use ${USER_LIMITS.username.min}–${USER_LIMITS.username.max} letters, digits, ".", "_", or "-".`
      );
    }
    return Outcome.ok(result.data);
  }

  static password(raw: string): Outcome<string, UsersFailureReason> {
    const result = userPasswordSchema.safeParse(raw);
    if (!result.success) {
      return Outcome.fail(
        "invalid_password",
        `Invalid password. Use ${USER_LIMITS.password.min}–${USER_LIMITS.password.max} characters.`
      );
    }
    return Outcome.ok(result.data);
  }

  static language(raw: string): Outcome<Language, UsersFailureReason> {
    const result = Validate.languageSchema.safeParse(raw);
    if (!result.success) {
      return Outcome.fail(
        "invalid_language",
        `Invalid --language "${raw}". Use one of: ${LANGUAGES.join(", ")}.`
      );
    }
    return Outcome.ok(result.data);
  }

  static permissions(raw: string): Outcome<number, UsersFailureReason> {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed.length === 0) {
      return Outcome.fail(
        "invalid_permissions",
        `Invalid permissions "${raw}". Use comma-separated names (${PERMISSION_NAMES.join(", ")}), "all", "none", or an integer bitmask (0–${ALL_USER_PERMISSIONS}).`
      );
    }

    if (/^\d+$/.test(trimmed)) {
      const mask = Number(trimmed);
      if (
        !Number.isSafeInteger(mask) ||
        mask < 0 ||
        mask > ALL_USER_PERMISSIONS
      ) {
        return Outcome.fail(
          "invalid_permissions",
          `Invalid permissions bitmask "${raw}". Must be an integer between 0 and ${ALL_USER_PERMISSIONS}.`
        );
      }
      return Outcome.ok(mask);
    }

    if (trimmed === "none") return Outcome.ok(0);
    if (trimmed === "all") return Outcome.ok(ALL_USER_PERMISSIONS);

    const parts = trimmed.split(",").map((part) => part.trim());
    let mask = 0;
    for (const part of parts) {
      const bit = PERMISSION_BY_LOWER.get(part);
      if (bit === undefined) {
        return Outcome.fail(
          "invalid_permissions",
          `Unknown permission "${part}" in "${raw}". Valid permissions: ${PERMISSION_NAMES.join(", ")} (or "all", "none", or 0–${ALL_USER_PERMISSIONS}).`
        );
      }
      mask |= bit;
    }

    return Outcome.ok(mask);
  }
}

function parseTargetScope(options: {
  client?: string;
  master?: boolean;
}): Outcome<string | null, UsersFailureReason> {
  if (options.master && options.client !== undefined) {
    return Outcome.fail(
      "invalid_scope",
      "Use either --client <id> or --master, not both."
    );
  }
  if (options.master) return Outcome.ok(null);
  if (options.client !== undefined) return Outcome.ok(options.client);

  return Outcome.fail("missing_scope", "Specify --client <id> or --master.");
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

async function requireClient(
  clientId: string
): Promise<Outcome<Client, UsersFailureReason>> {
  const client = await ClientRepository.getById(clientId);
  if (client === null) {
    return Outcome.fail("client_not_found", `No client "${clientId}"`);
  }
  return Outcome.ok(client);
}

async function assertUsernameAvailable(
  scope: string | null,
  username: string,
  excludeId?: number
): Promise<Outcome<void, UsersFailureReason>> {
  const taken = await UserRepository.isUsernameTaken(username, {
    clientId: scope,
    excludeId,
    includeMaster: true,
  });
  if (taken) {
    return Outcome.fail(
      "user_already_exists",
      scope === null
        ? `Username "${username}" is already taken by a tenant user.`
        : `Username "${username}" is already taken in client "${scope}" or by the master user.`
    );
  }
  return Outcome.ok();
}

async function assertScopeAvailable(
  scope: string | null,
  username: string
): Promise<Outcome<void, UsersFailureReason>> {
  if (scope === null) {
    const existing = await UserRepository.getMaster();
    if (existing !== null) {
      return Outcome.fail(
        "master_already_exists",
        `A master user ("${existing.username}") already exists. Edit or delete it first.`
      );
    }
  }

  return assertUsernameAvailable(scope, username);
}

async function requireUser(
  scope: string | null,
  rawTargetUsername?: string
): Promise<Outcome<User, UsersFailureReason>> {
  if (scope === null) {
    if (rawTargetUsername !== undefined) {
      return Outcome.fail(
        "invalid_scope",
        "Do not pass --user with --master; there is only one master user."
      );
    }

    const master = await UserRepository.getMaster();
    if (master === null) {
      return Outcome.fail(
        "user_not_found",
        `No user for ${formatScope(scope)}`
      );
    }
    return Outcome.ok(master);
  }

  const clientResult = await requireClient(scope);
  if (!clientResult.isSuccess) {
    return clientResult;
  }

  if (rawTargetUsername !== undefined) {
    const targetUsernameResult = Validate.username(rawTargetUsername);
    if (!targetUsernameResult.isSuccess) {
      return targetUsernameResult;
    }
    const targetUsername = targetUsernameResult.value;
    const user = await UserRepository.getByUsername(targetUsername, scope);
    if (user === null) {
      return Outcome.fail(
        "user_not_found",
        `No user "${targetUsername}" for client "${scope}"`
      );
    }
    return Outcome.ok(user);
  }

  const rows = await UserRepository.listByClient(scope);
  if (rows.length === 0) {
    return Outcome.fail("user_not_found", `No user for ${formatScope(scope)}`);
  }
  if (rows.length > 1) {
    const usernames = rows.map((row) => row.username);
    return Outcome.fail(
      "ambiguous_user",
      `Client "${scope}" has multiple users (${usernames.join(", ")}). Specify one with --user <username>.`
    );
  }

  return Outcome.ok(rows[0]);
}

async function list(options: {
  client?: string;
  master?: boolean;
}): Promise<Outcome<void, UsersFailureReason>> {
  let scope: string | null | undefined;
  if (options.master !== undefined || options.client !== undefined) {
    const scopeResult = parseTargetScope(options);
    if (!scopeResult.isSuccess) {
      return scopeResult;
    }
    scope = scopeResult.value;
  }

  let rows: User[];
  if (scope === undefined) {
    rows = await UserRepository.listAll();
  } else if (scope === null) {
    const master = await UserRepository.getMaster();
    rows = master ? [master] : [];
  } else {
    const clientResult = await requireClient(scope);
    if (!clientResult.isSuccess) {
      return clientResult;
    }
    rows = await UserRepository.listByClient(scope);
  }

  if (rows.length === 0) {
    console.log(
      "No users found. Create one with: create <username> <password> (--master | --client <id>)"
    );
    return Outcome.ok();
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
  return Outcome.ok();
}

async function create(
  rawUsername: string,
  rawPassword: string,
  options: { client?: string; master?: boolean; language?: string }
): Promise<Outcome<void, UsersFailureReason>> {
  const scopeResult = parseTargetScope(options);
  if (!scopeResult.isSuccess) {
    return scopeResult;
  }
  const usernameResult = Validate.username(rawUsername);
  if (!usernameResult.isSuccess) {
    return usernameResult;
  }
  const passwordResult = Validate.password(rawPassword);
  if (!passwordResult.isSuccess) {
    return passwordResult;
  }

  let language: Language = LANGUAGES[0];
  if (options.language !== undefined) {
    const languageResult = Validate.language(options.language);
    if (!languageResult.isSuccess) {
      return languageResult;
    }
    language = languageResult.value;
  }

  const scope = scopeResult.value;
  const username = usernameResult.value;
  const password = passwordResult.value;

  if (scope !== null) {
    const clientResult = await requireClient(scope);
    if (!clientResult.isSuccess) {
      return clientResult;
    }
  }

  const available = await assertScopeAvailable(scope, username);
  if (!available.isSuccess) {
    return available;
  }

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
  return Outcome.ok();
}

async function edit(options: {
  client?: string;
  master?: boolean;
  user?: string;
  username?: string;
  password?: string;
  language?: string;
}): Promise<Outcome<void, UsersFailureReason>> {
  const scopeResult = parseTargetScope(options);
  if (!scopeResult.isSuccess) {
    return scopeResult;
  }

  let newUsername: string | undefined;
  if (options.username !== undefined) {
    const usernameResult = Validate.username(options.username);
    if (!usernameResult.isSuccess) {
      return usernameResult;
    }
    newUsername = usernameResult.value;
  }

  let password: string | undefined;
  if (options.password !== undefined) {
    const passwordResult = Validate.password(options.password);
    if (!passwordResult.isSuccess) {
      return passwordResult;
    }
    password = passwordResult.value;
  }

  let language: Language | undefined;
  if (options.language !== undefined) {
    const languageResult = Validate.language(options.language);
    if (!languageResult.isSuccess) {
      return languageResult;
    }
    language = languageResult.value;
  }

  const scope = scopeResult.value;
  const currentResult = await requireUser(scope, options.user);
  if (!currentResult.isSuccess) {
    return currentResult;
  }
  const current = currentResult.value;
  const nextUsername = newUsername ?? current.username;

  if (newUsername !== undefined && newUsername !== current.username) {
    const available = await assertUsernameAvailable(
      scope,
      newUsername,
      current.id
    );
    if (!available.isSuccess) {
      return available;
    }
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
  return Outcome.ok();
}

async function setPermissions(
  rawUsername: string,
  rawPermissions: string,
  options: { client?: string; master?: boolean }
): Promise<Outcome<void, UsersFailureReason>> {
  const scopeResult = parseTargetScope(options);
  if (!scopeResult.isSuccess) {
    return scopeResult;
  }
  const scope = scopeResult.value;
  if (scope === null) {
    return Outcome.fail(
      "master_permissions_not_allowed",
      "Cannot set permissions on the master user; permissions only apply to tenant users."
    );
  }

  const usernameResult = Validate.username(rawUsername);
  if (!usernameResult.isSuccess) {
    return usernameResult;
  }
  const permissionsResult = Validate.permissions(rawPermissions);
  if (!permissionsResult.isSuccess) {
    return permissionsResult;
  }

  const currentResult = await requireUser(scope, usernameResult.value);
  if (!currentResult.isSuccess) {
    return currentResult;
  }
  const current = currentResult.value;
  const permissions = permissionsResult.value;

  await UserRepository.update(current.id, { permissions });
  console.log(
    `Updated permissions for ${formatTarget(scope, current.username)} (id: ${current.id}, permissions: ${formatPermissions(permissions)})`
  );
  return Outcome.ok();
}

async function remove(options: {
  client?: string;
  master?: boolean;
  user?: string;
}): Promise<Outcome<void, UsersFailureReason>> {
  const scopeResult = parseTargetScope(options);
  if (!scopeResult.isSuccess) {
    return scopeResult;
  }
  const scope = scopeResult.value;

  const currentResult = await requireUser(scope, options.user);
  if (!currentResult.isSuccess) {
    return currentResult;
  }
  const current = currentResult.value;

  await UserRepository.delete(current.id);
  console.log(
    `Deleted ${formatTarget(scope, current.username)} (id: ${current.id})`
  );
  return Outcome.ok();
}

async function main(): Promise<number> {
  const parsedCommand = parseCliCommand(COMMANDS);
  if (!parsedCommand.isSuccess) {
    console.error(`${parsedCommand.cause}\n\n${USAGE}`);
    return EXIT_CODE[parsedCommand.error];
  }

  const { command, positionals, values } = parsedCommand.value;

  switch (command) {
    case "help": {
      console.log(USAGE);
      return SUCCESS;
    }

    case "list": {
      const client = values["client"] as string | undefined;
      const master = values["master"] as boolean | undefined;

      const result = await list({ client, master });
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "create": {
      const [username, password] = positionals;
      const client = values["client"] as string | undefined;
      const master = values["master"] as boolean | undefined;
      const language = values["language"] as string | undefined;

      const result = await create(username, password, {
        client,
        master,
        language,
      });
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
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
        console.error(
          `edit needs at least one option: --username, --password, or --language\n\n${USAGE}`
        );
        return EXIT_CODE.edit_without_options;
      }

      const result = await edit({
        client,
        master,
        user,
        username,
        password,
        language,
      });
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "set-permissions": {
      const [username, permissions] = positionals;
      const client = values["client"] as string | undefined;
      const master = values["master"] as boolean | undefined;

      const result = await setPermissions(username, permissions, {
        client,
        master,
      });
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "delete": {
      if (!values.yes) {
        console.error(
          `delete requires confirmation. Add --yes to confirm.\n\n${USAGE}`
        );
        return EXIT_CODE.delete_without_confirmation;
      }

      const client = values["client"] as string | undefined;
      const master = values["master"] as boolean | undefined;
      const user = values["user"] as string | undefined;

      const result = await remove({ client, master, user });
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    default:
      return UNEXPECTED_ERROR;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = UNEXPECTED_ERROR;
  })
  .finally(() => db.$client.end());
