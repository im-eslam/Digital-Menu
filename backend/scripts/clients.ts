import { z } from "zod";
import { Outcome } from "../common/returns.ts";
import { db } from "../lib/db.ts";
import { CLIENT_LIMITS } from "../models/clients.ts";
import {
  ClientRepository,
  type Client,
  type UpdateClientPatch,
} from "../repositories/clients.ts";
import {
  parseCliCommand,
  type CliFailureReason,
  type CommandSpec,
} from "./lib/cli-args.ts";

// #region CLI setup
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

type ClientsFailureReason =
  | CliFailureReason
  | "edit_without_options"
  | "delete_without_confirmation"
  | "invalid_id"
  | "invalid_path"
  | "invalid_name"
  | "client_not_found"
  | "duplicate_id"
  | "duplicate_path";

const SUCCESS = 0;
const UNEXPECTED_ERROR = 255;
const EXIT_CODE: Record<ClientsFailureReason, number> = {
  no_command: 101,
  invalid_options: 102,
  unknown_command: 103,
  wrong_arguments: 104,
  edit_without_options: 201,
  delete_without_confirmation: 202,
  invalid_id: 203,
  invalid_path: 204,
  invalid_name: 205,
  client_not_found: 206,
  duplicate_id: 207,
  duplicate_path: 208,
};
// #endregion

// #region Validation & guards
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

  static id(raw: string): Outcome<string, ClientsFailureReason> {
    const result = Validate.idSchema.safeParse(raw);
    if (!result.success) {
      return Outcome.fail(
        "invalid_id",
        `Invalid ID "${raw}". Use ${CLIENT_LIMITS.id.min}–${CLIENT_LIMITS.id.max} lowercase letters or digits, separated by single hyphens.`
      );
    }
    return Outcome.ok(result.data);
  }

  static path(raw: string): Outcome<string, ClientsFailureReason> {
    const result = Validate.pathSchema.safeParse(raw);
    if (!result.success) {
      return Outcome.fail(
        "invalid_path",
        `Invalid path "${raw}". Use ${CLIENT_LIMITS.path.min}–${CLIENT_LIMITS.path.max} lowercase letters or digits, separated by single hyphens.`
      );
    }
    return Outcome.ok(result.data);
  }

  static name(raw: string): Outcome<string, ClientsFailureReason> {
    const result = Validate.nameSchema.safeParse(raw);
    if (!result.success) {
      return Outcome.fail(
        "invalid_name",
        `Invalid name "${raw}". Use ${CLIENT_LIMITS.name.min}–${CLIENT_LIMITS.name.max} characters.`
      );
    }
    return Outcome.ok(result.data);
  }
}

async function assertIdAvailable(
  id: string
): Promise<Outcome<void, ClientsFailureReason>> {
  if ((await ClientRepository.getById(id)) !== null) {
    return Outcome.fail("duplicate_id", `ID "${id}" is already taken`);
  }
  return Outcome.ok();
}

async function assertPathAvailable(
  path: string
): Promise<Outcome<void, ClientsFailureReason>> {
  if ((await ClientRepository.getByPath(path)) !== null) {
    return Outcome.fail("duplicate_path", `Path "${path}" is already taken`);
  }
  return Outcome.ok();
}

async function requireClient(
  id: string
): Promise<Outcome<Client, ClientsFailureReason>> {
  const client = await ClientRepository.getById(id);
  if (client === null) {
    return Outcome.fail("client_not_found", `No client "${id}"`);
  }
  return Outcome.ok(client);
}
// #endregion

// #region Commands
async function list(): Promise<void> {
  const rows = await ClientRepository.listAll();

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
): Promise<Outcome<void, ClientsFailureReason>> {
  const idResult = Validate.id(rawId);
  if (!idResult.isSuccess) {
    return Outcome.fail(idResult.error, idResult.cause);
  }
  const pathResult = Validate.path(rawPath);
  if (!pathResult.isSuccess) {
    return Outcome.fail(pathResult.error, pathResult.cause);
  }
  const nameResult = Validate.name(rawName);
  if (!nameResult.isSuccess) {
    return Outcome.fail(nameResult.error, nameResult.cause);
  }

  const id = idResult.value;
  const path = pathResult.value;
  const name = nameResult.value;

  const idAvailable = await assertIdAvailable(id);
  if (!idAvailable.isSuccess) {
    return Outcome.fail(idAvailable.error, idAvailable.cause);
  }
  const pathAvailable = await assertPathAvailable(path);
  if (!pathAvailable.isSuccess) {
    return Outcome.fail(pathAvailable.error, pathAvailable.cause);
  }

  await ClientRepository.insert({ id, name, path });
  console.log(`Created "${id}" (path: "${path}")`);
  return Outcome.ok();
}

async function edit(
  rawId: string,
  options: { name?: string; newId?: string; newPath?: string }
): Promise<Outcome<void, ClientsFailureReason>> {
  let name: string | undefined;
  if (options.name !== undefined) {
    const nameResult = Validate.name(options.name);
    if (!nameResult.isSuccess) {
      return Outcome.fail(nameResult.error, nameResult.cause);
    }
    name = nameResult.value;
  }

  let newId: string | undefined;
  if (options.newId !== undefined) {
    const newIdResult = Validate.id(options.newId);
    if (!newIdResult.isSuccess) {
      return Outcome.fail(newIdResult.error, newIdResult.cause);
    }
    newId = newIdResult.value;
  }

  let newPath: string | undefined;
  if (options.newPath !== undefined) {
    const newPathResult = Validate.path(options.newPath);
    if (!newPathResult.isSuccess) {
      return Outcome.fail(newPathResult.error, newPathResult.cause);
    }
    newPath = newPathResult.value;
  }

  const clientResult = await requireClient(rawId);
  if (!clientResult.isSuccess) {
    return Outcome.fail(clientResult.error, clientResult.cause);
  }
  const client = clientResult.value;

  if (newId !== undefined && newId !== client.id) {
    const idAvailable = await assertIdAvailable(newId);
    if (!idAvailable.isSuccess) {
      return Outcome.fail(idAvailable.error, idAvailable.cause);
    }
  }

  if (newPath !== undefined && newPath !== client.path) {
    const pathAvailable = await assertPathAvailable(newPath);
    if (!pathAvailable.isSuccess) {
      return Outcome.fail(pathAvailable.error, pathAvailable.cause);
    }
  }

  const patch: UpdateClientPatch = {};
  if (name !== undefined) patch.name = name;
  if (newId !== undefined) patch.id = newId;
  if (newPath !== undefined) patch.path = newPath;

  await ClientRepository.update(rawId, patch);
  console.log(`Updated "${newId ?? rawId}"`);
  return Outcome.ok();
}

async function enable(
  rawId: string
): Promise<Outcome<void, ClientsFailureReason>> {
  const clientResult = await requireClient(rawId);
  if (!clientResult.isSuccess) {
    return Outcome.fail(clientResult.error, clientResult.cause);
  }

  await ClientRepository.update(rawId, { isActive: true });
  console.log(`Enabled "${rawId}" (isActive: true)`);
  return Outcome.ok();
}

async function disable(
  rawId: string
): Promise<Outcome<void, ClientsFailureReason>> {
  const clientResult = await requireClient(rawId);
  if (!clientResult.isSuccess) {
    return Outcome.fail(clientResult.error, clientResult.cause);
  }

  await ClientRepository.update(rawId, { isActive: false });
  console.log(`Disabled "${rawId}" (isActive: false)`);
  return Outcome.ok();
}

async function remove(
  rawId: string
): Promise<Outcome<void, ClientsFailureReason>> {
  const clientResult = await requireClient(rawId);
  if (!clientResult.isSuccess) {
    return Outcome.fail(clientResult.error, clientResult.cause);
  }

  await ClientRepository.delete(rawId);
  console.log(`Deleted "${rawId}" and all of its data`);
  return Outcome.ok();
}
// #endregion

// #region Entry point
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
      await list();
      return SUCCESS;
    }

    case "create": {
      const [id, path, name] = positionals;
      const result = await create(id, path, name);
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "edit": {
      const [id] = positionals;
      const name = values["name"] as string | undefined;
      const newId = values["id"] as string | undefined;
      const newPath = values["path"] as string | undefined;

      if (name === undefined && newId === undefined && newPath === undefined) {
        console.error(
          `edit needs at least one option: --name, --id, or --path\n\n${USAGE}`
        );
        return EXIT_CODE.edit_without_options;
      }

      const result = await edit(id, { name, newId, newPath });
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "enable": {
      const [id] = positionals;
      const result = await enable(id);
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "disable": {
      const [id] = positionals;
      const result = await disable(id);
      if (!result.isSuccess) {
        console.error(`${result.cause}\n\n${USAGE}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "delete": {
      const [id] = positionals;
      if (!values.yes) {
        console.error(`delete is permanent. Add --yes to confirm.\n\n${USAGE}`);
        return EXIT_CODE.delete_without_confirmation;
      }

      const result = await remove(id);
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
// #endregion
