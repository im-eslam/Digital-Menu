import { z } from "zod";
import { Outcome } from "../common/returns.ts";
import { db } from "../lib/db.ts";
import { deletePrefix } from "../lib/r2.ts";
import type { Client } from "../models/clients.ts";
import { MENU_CONFIG_LIMITS, type MenuConfig } from "../models/menu-config.ts";
import { ClientRepository } from "../repositories/clients.ts";
import { MenuConfigRepository } from "../repositories/menu-config.ts";
import {
  parseCliCommand,
  type CliFailureReason,
  type CommandSpec,
} from "./lib/cli-args.ts";

const USAGE = `npm run script:menu -- <command>

Menu config commands:
  help
  list                               Show every menu config: id, clientId, currency, updatedAt
  create <client-id> <currency>      Create a menu config for a client (e.g. EGP, USD)
  edit <client-id> [options]         Change a client's menu config. At least one option is required
  delete <client-id> --yes           Permanently delete a client's menu and all of its menu data

Options for edit:
  --currency <currency>              New 3-letter ISO 4217 currency code (e.g. EGP, USD)

Options for delete:
  --yes                              Required. Confirms the permanent delete, which cannot be undone`;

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
      currency: { type: "string" },
    },
  },
  delete: {
    args: 1,
    options: {
      yes: { type: "boolean" },
    },
  },
} satisfies Record<string, CommandSpec>;

type FailureReason =
  | CliFailureReason
  | "edit_without_options"
  | "delete_without_confirmation"
  | "invalid_currency"
  | "client_not_found"
  | "menu_not_found"
  | "menu_already_exists";

const SUCCESS = 0;
const UNEXPECTED_ERROR = 255;
const EXIT_CODE: Record<FailureReason, number> = {
  no_command: 101,
  invalid_options: 102,
  unknown_command: 103,
  wrong_arguments: 104,
  edit_without_options: 201,
  delete_without_confirmation: 202,
  invalid_currency: 203,
  client_not_found: 204,
  menu_not_found: 205,
  menu_already_exists: 206,
};

class Validate {
  static currencySchema = z
    .string()
    .trim()
    .toUpperCase()
    .min(MENU_CONFIG_LIMITS.currency.min)
    .max(MENU_CONFIG_LIMITS.currency.max)
    .regex(MENU_CONFIG_LIMITS.currency.pattern);

  static currency(raw: string): Outcome<string, FailureReason> {
    const result = Validate.currencySchema.safeParse(raw);
    if (!result.success) {
      return Outcome.fail(
        "invalid_currency",
        `Invalid currency "${raw}". Use a ${MENU_CONFIG_LIMITS.currency.min}-letter ISO 4217 code (e.g. EGP, USD).`
      );
    }
    return Outcome.ok(result.data);
  }
}

async function requireClient(
  clientId: string
): Promise<Outcome<Client, FailureReason>> {
  const client = await ClientRepository.getById(clientId);
  if (client === null) {
    return Outcome.fail("client_not_found", `No client "${clientId}"`);
  }
  return Outcome.ok(client);
}

async function requireMenuConfig(
  clientId: string
): Promise<Outcome<MenuConfig, FailureReason>> {
  const config = await MenuConfigRepository.getByClient(clientId);
  if (config === null) {
    return Outcome.fail("menu_not_found", `No menu config for "${clientId}"`);
  }
  return Outcome.ok(config);
}

async function list(): Promise<void> {
  const rows = await MenuConfigRepository.list();

  if (rows.length === 0) {
    console.log("No menus yet. Create one with: create <client-id> <currency>");
    return;
  }

  console.table(rows);
}

async function create(
  clientId: string,
  rawCurrency: string
): Promise<Outcome<void, FailureReason>> {
  const currencyResult = Validate.currency(rawCurrency);
  if (!currencyResult.isSuccess) return currencyResult;

  const clientResult = await requireClient(clientId);
  if (!clientResult.isSuccess) return clientResult;

  const exists = await MenuConfigRepository.existsByClient(clientId);
  if (exists) {
    return Outcome.fail(
      "menu_already_exists",
      `Menu config already exists for "${clientId}". Use edit or delete first`
    );
  }

  const created = await MenuConfigRepository.insert({
    clientId,
    currency: currencyResult.value,
  });
  console.log(
    `Created menu for "${clientId}" (id: ${created.id}, currency: ${created.currency})`
  );
  return Outcome.ok();
}

async function edit(
  clientId: string,
  options: { currency?: string }
): Promise<Outcome<void, FailureReason>> {
  let currency: string | undefined;
  if (options.currency !== undefined) {
    const currencyResult = Validate.currency(options.currency);
    if (!currencyResult.isSuccess) return currencyResult;
    currency = currencyResult.value;
  }

  const clientResult = await requireClient(clientId);
  if (!clientResult.isSuccess) return clientResult;

  const configResult = await requireMenuConfig(clientId);
  if (!configResult.isSuccess) return configResult;
  const current = configResult.value;

  const updated =
    (await MenuConfigRepository.update(current.id, { currency })) ?? current;
  console.log(
    `Updated menu for "${clientId}" (id: ${updated.id}, currency: ${updated.currency})`
  );
  return Outcome.ok();
}

async function remove(clientId: string): Promise<Outcome<void, FailureReason>> {
  const clientResult = await requireClient(clientId);
  if (!clientResult.isSuccess) return clientResult;

  const configResult = await requireMenuConfig(clientId);
  if (!configResult.isSuccess) return configResult;
  const current = configResult.value;

  await MenuConfigRepository.delete(current.id);

  let deletedObjects = 0;
  try {
    deletedObjects = await deletePrefix(`${clientId}/`);
  } catch (error) {
    console.warn(
      `Warning: failed to delete R2 objects under "${clientId}/": ${error instanceof Error ? error.message : String(error)}`
    );
  }

  console.log(
    `Deleted menu for "${clientId}" (id: ${current.id}) and all of its menu data (${deletedObjects} R2 object${deletedObjects === 1 ? "" : "s"} removed)`
  );
  return Outcome.ok();
}

async function main(): Promise<number> {
  const parsedCommand = parseCliCommand(COMMANDS);
  if (!parsedCommand.isSuccess) {
    console.error(`${parsedCommand.cause}`);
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
      const [clientId, currency] = positionals;
      const result = await create(clientId, currency);
      if (!result.isSuccess) {
        console.error(`${result.cause}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "edit": {
      const [clientId] = positionals;
      const currency = values["currency"] as string | undefined;

      if (currency === undefined) {
        console.error("edit needs at least one option: --currency");
        return EXIT_CODE.edit_without_options;
      }

      const result = await edit(clientId, { currency });
      if (!result.isSuccess) {
        console.error(`${result.cause}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "delete": {
      const [clientId] = positionals;
      if (!values.yes) {
        console.error("delete is permanent. Add --yes to confirm.");
        return EXIT_CODE.delete_without_confirmation;
      }

      const result = await remove(clientId);
      if (!result.isSuccess) {
        console.error(`${result.cause}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }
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
