import { access } from "node:fs/promises";
import path from "node:path";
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
import {
  MenuSheet,
  MenuSheetError,
  type ParsedMenuSheet,
} from "./lib/menu-sheet.ts";
import { MenuSync, type MenuSyncSummary } from "./lib/menu-sync.ts";

const USAGE = `npm run script:menu -- <command>

Menu config commands:
  help
  list                                     Show every menu config: id, clientId, currency, updatedAt
  create <client-id> <currency>            Create a menu config for a client (e.g. EGP, USD)
  edit <client-id> [options]               Change a client's menu config. At least one option is required
  delete <client-id> --yes                 Permanently delete a client's menu, data, and R2 images

Spreadsheet commands:
  template <file.xlsx>                     Generate a starter .xlsx template with example rows
  export <client-id> <file.xlsx>           Export a client's current menu to an editable .xlsx workbook
  import <client-id> <file.xlsx> [options] Validate, diff, and sync a .xlsx workbook into a client's menu

Options for edit:
  --currency <currency>                    New 3-letter ISO 4217 currency code (e.g. EGP, USD)

Options for delete:
  --yes                                    Required. Confirms the permanent delete, which cannot be undone

Options for import:
  --dry-run                                Parse, validate, and show the diff summary without writing
  --yes                                    Required when the sync deletes existing rows or clears images`;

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
  template: {
    args: 1,
    options: {},
  },
  export: {
    args: 2,
    options: {},
  },
  import: {
    args: 2,
    options: {
      "dry-run": { type: "boolean" },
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
  | "menu_already_exists"
  | "import_deletions_without_confirmation"
  | "invalid_sheet"
  | "file_error";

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
  import_deletions_without_confirmation: 207,
  invalid_sheet: 208,
  file_error: 209,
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

function formatSummary(summary: MenuSyncSummary): string {
  const lines = [
    `  Categories: +${summary.categories.created} created, ~${summary.categories.updated} updated, -${summary.categories.deleted} deleted${summary.categories.reordered ? ", reordered" : ""}`,
    `  Addons:     +${summary.addons.created} created, ~${summary.addons.updated} updated, -${summary.addons.deleted} deleted`,
    `  Products:   +${summary.products.created} created, ~${summary.products.updated} updated, -${summary.products.deleted} deleted${summary.products.reorderedCategories > 0 ? `, reordered (${summary.products.reorderedCategories} group${summary.products.reorderedCategories === 1 ? "" : "s"})` : ""}${summary.products.imagesUploaded > 0 ? `, ${summary.products.imagesUploaded} image${summary.products.imagesUploaded === 1 ? "" : "s"} uploaded` : ""}${summary.products.imagesDeleted > 0 ? `, ${summary.products.imagesDeleted} image${summary.products.imagesDeleted === 1 ? "" : "s"} cleared` : ""}`,
    `  Signatures: +${summary.signatures.added} added, -${summary.signatures.removed} removed${summary.signatures.reordered ? ", reordered" : ""}`,
    `  Pairings:   +${summary.pairings.created} created, ~${summary.pairings.updated} updated, -${summary.pairings.deleted} deleted${summary.pairings.reordered ? ", reordered" : ""}`,
    `  Popup:      ${summary.popup}`,
  ];
  return lines.join("\n");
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

async function writeTemplate(
  rawFilePath: string
): Promise<Outcome<void, FailureReason>> {
  const filePath = path.resolve(rawFilePath);
  try {
    await MenuSheet.writeTemplate(filePath);
  } catch (error) {
    return Outcome.fail(
      "file_error",
      `Failed to write template "${filePath}": ${error instanceof Error ? error.message : String(error)}`
    );
  }
  console.log(`Wrote menu spreadsheet template to ${filePath}`);
  return Outcome.ok();
}

async function exportMenu(
  clientId: string,
  rawFilePath: string
): Promise<Outcome<void, FailureReason>> {
  const clientResult = await requireClient(clientId);
  if (!clientResult.isSuccess) return clientResult;

  const configResult = await requireMenuConfig(clientId);
  if (!configResult.isSuccess) return configResult;

  const menu = await MenuSync.loadCurrentMenu(configResult.value.id);
  const filePath = path.resolve(rawFilePath);
  try {
    await MenuSheet.exportWorkbook(menu, filePath);
  } catch (error) {
    return Outcome.fail(
      "file_error",
      `Failed to write export "${filePath}": ${error instanceof Error ? error.message : String(error)}`
    );
  }

  console.log(
    `Exported menu for "${clientId}" to ${filePath} (${menu.categories.length} categories, ${menu.addons.length} addons, ${menu.products.length} products, ${menu.signatures.length} signatures, ${menu.pairings.length} pairings, popup: ${menu.popup ? "yes" : "none"})`
  );
  return Outcome.ok();
}

async function importMenu(
  clientId: string,
  rawFilePath: string,
  options: { dryRun: boolean; yes: boolean }
): Promise<Outcome<void, FailureReason>> {
  const clientResult = await requireClient(clientId);
  if (!clientResult.isSuccess) return clientResult;

  const configResult = await requireMenuConfig(clientId);
  if (!configResult.isSuccess) return configResult;

  const filePath = path.resolve(rawFilePath);
  try {
    await access(filePath);
  } catch {
    return Outcome.fail(
      "file_error",
      `Spreadsheet file not found: ${filePath}`
    );
  }

  let parsed: ParsedMenuSheet;
  try {
    parsed = await MenuSheet.parseWorkbook(filePath);
  } catch (error) {
    if (error instanceof MenuSheetError) {
      return Outcome.fail("invalid_sheet", error.message);
    }
    return Outcome.fail(
      "file_error",
      `Failed to read spreadsheet "${filePath}": ${error instanceof Error ? error.message : String(error)}`
    );
  }

  const planResult = await MenuSync.buildPlan(
    configResult.value.id,
    parsed,
    path.dirname(filePath)
  );
  if (!planResult.isSuccess) return planResult;
  const plan = planResult.value;

  if (!plan.summary.hasChanges) {
    console.log(`Menu for "${clientId}" is already up to date — no changes.`);
    return Outcome.ok();
  }

  if (options.dryRun) {
    console.log(`Dry run for "${clientId}" (no changes applied):`);
    console.log(formatSummary(plan.summary));
    return Outcome.ok();
  }

  if (plan.summary.totalDeletions > 0 && !options.yes) {
    console.log(`Planned changes for "${clientId}":`);
    console.log(formatSummary(plan.summary));
    return Outcome.fail(
      "import_deletions_without_confirmation",
      `Import includes ${plan.summary.totalDeletions} deletion${plan.summary.totalDeletions === 1 ? "" : "s"} / image clear${plan.summary.totalDeletions === 1 ? "" : "s"}. Re-run with --yes to confirm.`
    );
  }

  await MenuSync.executePlan(configResult.value.id, clientId, plan);
  console.log(`Synced menu for "${clientId}":`);
  console.log(formatSummary(plan.summary));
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

    case "template": {
      const [filePath] = positionals;
      const result = await writeTemplate(filePath);
      if (!result.isSuccess) {
        console.error(`${result.cause}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "export": {
      const [clientId, filePath] = positionals;
      const result = await exportMenu(clientId, filePath);
      if (!result.isSuccess) {
        console.error(`${result.cause}`);
        return EXIT_CODE[result.error];
      }
      return SUCCESS;
    }

    case "import": {
      const [clientId, filePath] = positionals;
      const result = await importMenu(clientId, filePath, {
        dryRun: Boolean(values["dry-run"]),
        yes: Boolean(values.yes),
      });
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
