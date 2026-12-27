import { z } from "zod";
import { Outcome } from "../common/returns.ts";
import { db } from "../lib/db.ts";
import { hashPassword } from "../lib/password.ts";
import type { Client } from "../models/clients/clients.ts";
import {
  ALL_USER_PERMISSIONS,
  LANGUAGES,
  USER_LIMITS,
  USER_PERMISSIONS,
  type User,
} from "../models/users.ts";
import { ClientRepository } from "../repositories/clients.ts";
import { UserRepository, type UpdateUserPatch } from "../repositories/users.ts";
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

Tenant user commands:
  help
  list [options]                                   Show all users, or one client's users
  create <client-id> <username> <password> [opts]  Create a tenant user (defaults: all permissions, language "en")
  edit <client-id> <username> [options]            Change a tenant user. At least one option is required
  delete <client-id> <username> --yes              Permanently delete a tenant user

Master user commands:
  master-show                                      Show the master user
  master-create <username> <password> [options]    Create the single master user
  master-edit [options]                            Change the master user. At least one option is required
  master-delete --yes                              Permanently delete the master user

Options for list:
  --client <id>              Show only users belonging to this client ID

Options for create / master-create:
  --language <en|ar>         Preferred UI language (default "${LANGUAGES[0]}")
  --permissions <perms>      Tenant create only (default "all")

Options for edit / master-edit:
  --username <new-username>  New username
  --password <new-password>  New password
  --language <en|ar>         New preferred UI language
  --permissions <perms>      Tenant edit only

Permissions (<perms>):
  Comma-separated names (${PERMISSION_NAMES.join(", ")}), "all", "none",
  or an integer bitmask (0–${ALL_USER_PERMISSIONS}).

Options for delete / master-delete:
  --yes                      Required. Confirms the permanent delete, which cannot be undone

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
    },
  },
  create: {
    args: 3,
    options: {
      language: { type: "string" },
      permissions: { type: "string" },
    },
  },
  edit: {
    args: 2,
    options: {
      username: { type: "string" },
      password: { type: "string" },
      language: { type: "string" },
      permissions: { type: "string" },
    },
  },
  delete: {
    args: 2,
    options: {
      yes: { type: "boolean" },
    },
  },
  "master-show": {
    args: 0,
    options: {},
  },
  "master-create": {
    args: 2,
    options: {
      language: { type: "string" },
    },
  },
  "master-edit": {
    args: 0,
    options: {
      username: { type: "string" },
      password: { type: "string" },
      language: { type: "string" },
    },
  },
  "master-delete": {
    args: 0,
    options: {
      yes: { type: "boolean" },
    },
  },
} satisfies Record<string, CommandSpec>;

type UsersFailureReason =
  | CliFailureReason
  | "edit_without_options"
  | "delete_without_confirmation"
  | "invalid_username"
  | "invalid_password"
  | "invalid_language"
  | "invalid_permissions"
  | "client_not_found"
  | "user_not_found"
  | "master_not_found"
  | "master_already_exists"
  | "duplicate_username";

const SUCCESS = 0;
const UNEXPECTED_ERROR = 255;
const EXIT_CODE: Record<UsersFailureReason, number> = {
  no_command: 101,
  invalid_options: 102,
  unknown_command: 103,
  wrong_arguments: 104,
  edit_without_options: 201,
  delete_without_confirmation: 202,
  invalid_username: 203,
  invalid_password: 204,
  invalid_language: 205,
  invalid_permissions: 206,
  client_not_found: 207,
  user_not_found: 208,
  master_not_found: 209,
  master_already_exists: 210,
  duplicate_username: 211,
};

class Validate {
  static usernameSchema = z
    .string()
    .trim()
    .toLowerCase()
    .min(USER_LIMITS.username.min)
    .max(USER_LIMITS.username.max)
    .regex(USER_LIMITS.username.pattern);

  static passwordSchema = z
    .string()
    .min(USER_LIMITS.password.min)
    .max(USER_LIMITS.password.max);

  static languageSchema = z.enum(LANGUAGES);

  static username(raw: string): Outcome<string, UsersFailureReason> {
    const result = Validate.usernameSchema.safeParse(raw);
    if (!result.success) {
      return Outcome.fail(
        "invalid_username",
        `Invalid username "${raw}". Start with a letter or digit, and use ${USER_LIMITS.username.min}–${USER_LIMITS.username.max} letters, digits, ".", "_", or "-".`
      );
    }
    return Outcome.ok(result.data);
  }

  static password(raw: string): Outcome<string, UsersFailureReason> {
    const result = Validate.passwordSchema.safeParse(raw);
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

function formatPermissions(permissions: number): string {
  const names = PERMISSION_NAMES.filter(
    (name) => (permissions & USER_PERMISSIONS[name]) !== 0
  );
  return names.length > 0 ? `${names.join(", ")} (${permissions})` : "none (0)";
}

function formatUserRow(row: User) {
  return {
    id: row.id,
    scope: row.isMaster ? "master" : row.clientId,
    username: row.username,
    language: row.language,
    permissions: row.isMaster ? "—" : formatPermissions(row.permissions),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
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

async function requireTenantUser(
  clientId: string,
  username: string
): Promise<Outcome<User, UsersFailureReason>> {
  const user = await UserRepository.getByUsername(username, clientId);
  if (user === null) {
    return Outcome.fail(
      "user_not_found",
      `No user "${username}" for client "${clientId}"`
    );
  }
  return Outcome.ok(user);
}

async function requireMaster(): Promise<Outcome<User, UsersFailureReason>> {
  const master = await UserRepository.getMaster();
  if (master === null) {
    return Outcome.fail("master_not_found", "No master user exists");
  }
  return Outcome.ok(master);
}

async function assertTenantUsernameAvailable(
  clientId: string,
  username: string,
  excludeId?: number
): Promise<Outcome<void, UsersFailureReason>> {
  const taken = await UserRepository.isUsernameTaken(username, {
    clientId,
    excludeId,
    includeMaster: true,
  });
  if (taken) {
    return Outcome.fail(
      "duplicate_username",
      `Username "${username}" is already taken in client "${clientId}" or by the master user`
    );
  }
  return Outcome.ok();
}

async function assertMasterUsernameAvailable(
  username: string,
  excludeId?: number
): Promise<Outcome<void, UsersFailureReason>> {
  const taken = await UserRepository.isUsernameTaken(username, {
    clientId: null,
    excludeId,
    includeMaster: true,
  });
  if (taken) {
    return Outcome.fail(
      "duplicate_username",
      `Username "${username}" is already taken by a tenant user`
    );
  }
  return Outcome.ok();
}

async function list(
  clientId?: string
): Promise<Outcome<void, UsersFailureReason>> {
  let rows: User[];
  if (clientId !== undefined) {
    const clientResult = await requireClient(clientId);
    if (!clientResult.isSuccess) {
      return Outcome.fail(clientResult.error, clientResult.cause);
    }
    rows = await UserRepository.listByClient(clientId);
  } else {
    rows = await UserRepository.listAll();
  }

  if (rows.length === 0) {
    console.log(
      clientId !== undefined
        ? `No users yet for client "${clientId}". Create one with: create ${clientId} <username> <password>`
        : "No users yet. Create one with: create <client-id> <username> <password> (or master-create <username> <password>)"
    );
    return Outcome.ok();
  }

  console.table(rows.map(formatUserRow));
  return Outcome.ok();
}

async function create(
  clientId: string,
  rawUsername: string,
  rawPassword: string,
  options: { language?: string; permissions?: string }
): Promise<Outcome<void, UsersFailureReason>> {
  const usernameResult = Validate.username(rawUsername);
  if (!usernameResult.isSuccess) {
    return Outcome.fail(usernameResult.error, usernameResult.cause);
  }
  const passwordResult = Validate.password(rawPassword);
  if (!passwordResult.isSuccess) {
    return Outcome.fail(passwordResult.error, passwordResult.cause);
  }

  let language: Language = LANGUAGES[0];
  if (options.language !== undefined) {
    const languageResult = Validate.language(options.language);
    if (!languageResult.isSuccess) {
      return Outcome.fail(languageResult.error, languageResult.cause);
    }
    language = languageResult.value;
  }

  let permissions: number = ALL_USER_PERMISSIONS;
  if (options.permissions !== undefined) {
    const permissionsResult = Validate.permissions(options.permissions);
    if (!permissionsResult.isSuccess) {
      return Outcome.fail(permissionsResult.error, permissionsResult.cause);
    }
    permissions = permissionsResult.value;
  }

  const clientResult = await requireClient(clientId);
  if (!clientResult.isSuccess) {
    return Outcome.fail(clientResult.error, clientResult.cause);
  }

  const username = usernameResult.value;
  const password = passwordResult.value;

  const usernameAvailable = await assertTenantUsernameAvailable(
    clientId,
    username
  );
  if (!usernameAvailable.isSuccess) {
    return Outcome.fail(usernameAvailable.error, usernameAvailable.cause);
  }

  const passwordHash = await hashPassword(password);
  const created = await UserRepository.insert({
    isMaster: false,
    clientId,
    username,
    passwordHash,
    language,
    permissions,
  });

  console.log(
    `Created user "${created.username}" for "${clientId}" (id: ${created.id}, language: ${created.language}, permissions: ${formatPermissions(created.permissions)})`
  );
  return Outcome.ok();
}

async function edit(
  clientId: string,
  rawTargetUsername: string,
  options: {
    username?: string;
    password?: string;
    language?: string;
    permissions?: string;
  }
): Promise<Outcome<void, UsersFailureReason>> {
  const targetUsernameResult = Validate.username(rawTargetUsername);
  if (!targetUsernameResult.isSuccess) {
    return Outcome.fail(targetUsernameResult.error, targetUsernameResult.cause);
  }

  let newUsername: string | undefined;
  if (options.username !== undefined) {
    const usernameResult = Validate.username(options.username);
    if (!usernameResult.isSuccess) {
      return Outcome.fail(usernameResult.error, usernameResult.cause);
    }
    newUsername = usernameResult.value;
  }

  let password: string | undefined;
  if (options.password !== undefined) {
    const passwordResult = Validate.password(options.password);
    if (!passwordResult.isSuccess) {
      return Outcome.fail(passwordResult.error, passwordResult.cause);
    }
    password = passwordResult.value;
  }

  let language: Language | undefined;
  if (options.language !== undefined) {
    const languageResult = Validate.language(options.language);
    if (!languageResult.isSuccess) {
      return Outcome.fail(languageResult.error, languageResult.cause);
    }
    language = languageResult.value;
  }

  let permissions: number | undefined;
  if (options.permissions !== undefined) {
    const permissionsResult = Validate.permissions(options.permissions);
    if (!permissionsResult.isSuccess) {
      return Outcome.fail(permissionsResult.error, permissionsResult.cause);
    }
    permissions = permissionsResult.value;
  }

  const clientResult = await requireClient(clientId);
  if (!clientResult.isSuccess) {
    return Outcome.fail(clientResult.error, clientResult.cause);
  }

  const userResult = await requireTenantUser(
    clientId,
    targetUsernameResult.value
  );
  if (!userResult.isSuccess) {
    return Outcome.fail(userResult.error, userResult.cause);
  }
  const current = userResult.value;

  if (newUsername !== undefined && newUsername !== current.username) {
    const usernameAvailable = await assertTenantUsernameAvailable(
      clientId,
      newUsername,
      current.id
    );
    if (!usernameAvailable.isSuccess) {
      return Outcome.fail(usernameAvailable.error, usernameAvailable.cause);
    }
  }

  const patch: UpdateUserPatch = {};
  if (newUsername !== undefined) patch.username = newUsername;
  if (password !== undefined) patch.passwordHash = await hashPassword(password);
  if (language !== undefined) patch.language = language;
  if (permissions !== undefined) patch.permissions = permissions;

  const updated = (await UserRepository.update(current.id, patch)) ?? current;
  console.log(
    `Updated user "${updated.username}" for "${clientId}" (id: ${updated.id}, language: ${updated.language}, permissions: ${formatPermissions(updated.permissions)})`
  );
  return Outcome.ok();
}

async function remove(
  clientId: string,
  rawTargetUsername: string
): Promise<Outcome<void, UsersFailureReason>> {
  const targetUsernameResult = Validate.username(rawTargetUsername);
  if (!targetUsernameResult.isSuccess) {
    return Outcome.fail(targetUsernameResult.error, targetUsernameResult.cause);
  }

  const clientResult = await requireClient(clientId);
  if (!clientResult.isSuccess) {
    return Outcome.fail(clientResult.error, clientResult.cause);
  }

  const userResult = await requireTenantUser(
    clientId,
    targetUsernameResult.value
  );
  if (!userResult.isSuccess) {
    return Outcome.fail(userResult.error, userResult.cause);
  }
  const current = userResult.value;

  await UserRepository.delete(current.id, clientId);
  console.log(
    `Deleted user "${current.username}" for "${clientId}" (id: ${current.id})`
  );
  return Outcome.ok();
}

async function masterShow(): Promise<void> {
  const master = await UserRepository.getMaster();
  if (master === null) {
    console.log(
      "No master user yet. Create one with: master-create <username> <password>"
    );
    return;
  }

  console.table([formatUserRow(master)]);
}

async function masterCreate(
  rawUsername: string,
  rawPassword: string,
  options: { language?: string }
): Promise<Outcome<void, UsersFailureReason>> {
  const usernameResult = Validate.username(rawUsername);
  if (!usernameResult.isSuccess) {
    return Outcome.fail(usernameResult.error, usernameResult.cause);
  }
  const passwordResult = Validate.password(rawPassword);
  if (!passwordResult.isSuccess) {
    return Outcome.fail(passwordResult.error, passwordResult.cause);
  }

  let language: Language = LANGUAGES[0];
  if (options.language !== undefined) {
    const languageResult = Validate.language(options.language);
    if (!languageResult.isSuccess) {
      return Outcome.fail(languageResult.error, languageResult.cause);
    }
    language = languageResult.value;
  }

  const existing = await UserRepository.getMaster();
  if (existing !== null) {
    return Outcome.fail(
      "master_already_exists",
      `Master user "${existing.username}" already exists. Use master-edit or master-delete first`
    );
  }

  const username = usernameResult.value;
  const password = passwordResult.value;

  const usernameAvailable = await assertMasterUsernameAvailable(username);
  if (!usernameAvailable.isSuccess) {
    return Outcome.fail(usernameAvailable.error, usernameAvailable.cause);
  }

  const passwordHash = await hashPassword(password);
  const created = await UserRepository.insert({
    isMaster: true,
    clientId: null,
    username,
    passwordHash,
    language,
  });

  console.log(
    `Created master user "${created.username}" (id: ${created.id}, language: ${created.language})`
  );
  return Outcome.ok();
}

async function masterEdit(options: {
  username?: string;
  password?: string;
  language?: string;
}): Promise<Outcome<void, UsersFailureReason>> {
  let newUsername: string | undefined;
  if (options.username !== undefined) {
    const usernameResult = Validate.username(options.username);
    if (!usernameResult.isSuccess) {
      return Outcome.fail(usernameResult.error, usernameResult.cause);
    }
    newUsername = usernameResult.value;
  }

  let password: string | undefined;
  if (options.password !== undefined) {
    const passwordResult = Validate.password(options.password);
    if (!passwordResult.isSuccess) {
      return Outcome.fail(passwordResult.error, passwordResult.cause);
    }
    password = passwordResult.value;
  }

  let language: Language | undefined;
  if (options.language !== undefined) {
    const languageResult = Validate.language(options.language);
    if (!languageResult.isSuccess) {
      return Outcome.fail(languageResult.error, languageResult.cause);
    }
    language = languageResult.value;
  }

  const masterResult = await requireMaster();
  if (!masterResult.isSuccess) {
    return Outcome.fail(masterResult.error, masterResult.cause);
  }
  const current = masterResult.value;

  if (newUsername !== undefined && newUsername !== current.username) {
    const usernameAvailable = await assertMasterUsernameAvailable(
      newUsername,
      current.id
    );
    if (!usernameAvailable.isSuccess) {
      return Outcome.fail(usernameAvailable.error, usernameAvailable.cause);
    }
  }

  const patch: UpdateUserPatch = {};
  if (newUsername !== undefined) patch.username = newUsername;
  if (password !== undefined) patch.passwordHash = await hashPassword(password);
  if (language !== undefined) patch.language = language;

  const updated = (await UserRepository.update(current.id, patch)) ?? current;
  console.log(
    `Updated master user "${updated.username}" (id: ${updated.id}, language: ${updated.language})`
  );
  return Outcome.ok();
}

async function masterRemove(): Promise<Outcome<void, UsersFailureReason>> {
  const masterResult = await requireMaster();
  if (!masterResult.isSuccess) {
    return Outcome.fail(masterResult.error, masterResult.cause);
  }
  const current = masterResult.value;

  await UserRepository.delete(current.id);
  console.log(`Deleted master user "${current.username}" (id: ${current.id})`);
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
      const result = await list(client);
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "create": {
      const [clientId, username, password] = positionals;
      const language = values["language"] as string | undefined;
      const permissions = values["permissions"] as string | undefined;

      const result = await create(clientId, username, password, {
        language,
        permissions,
      });
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "edit": {
      const [clientId, targetUsername] = positionals;
      const username = values["username"] as string | undefined;
      const password = values["password"] as string | undefined;
      const language = values["language"] as string | undefined;
      const permissions = values["permissions"] as string | undefined;

      if (
        username === undefined &&
        password === undefined &&
        language === undefined &&
        permissions === undefined
      ) {
        console.error(
          `edit needs at least one option: --username, --password, --language, or --permissions\n\n${USAGE}`
        );
        return EXIT_CODE.edit_without_options;
      }

      const result = await edit(clientId, targetUsername, {
        username,
        password,
        language,
        permissions,
      });
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "delete": {
      const [clientId, targetUsername] = positionals;
      if (!values.yes) {
        console.error(`delete is permanent. Add --yes to confirm.\n\n${USAGE}`);
        return EXIT_CODE.delete_without_confirmation;
      }

      const result = await remove(clientId, targetUsername);
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "master-show": {
      await masterShow();
      return SUCCESS;
    }

    case "master-create": {
      const [username, password] = positionals;
      const language = values["language"] as string | undefined;

      const result = await masterCreate(username, password, { language });
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "master-edit": {
      const username = values["username"] as string | undefined;
      const password = values["password"] as string | undefined;
      const language = values["language"] as string | undefined;

      if (
        username === undefined &&
        password === undefined &&
        language === undefined
      ) {
        console.error(
          `master-edit needs at least one option: --username, --password, or --language\n\n${USAGE}`
        );
        return EXIT_CODE.edit_without_options;
      }

      const result = await masterEdit({ username, password, language });
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "master-delete": {
      if (!values.yes) {
        console.error(
          `master-delete is permanent. Add --yes to confirm.\n\n${USAGE}`
        );
        return EXIT_CODE.delete_without_confirmation;
      }

      const result = await masterRemove();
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
