import path from "node:path";
import { and, DrizzleQueryError, eq } from "drizzle-orm";
import pg from "pg";
import { db } from "../db.ts";
import { currencySchema } from "../features/menu/dtos/menu-write-dto.ts";
import {
  clients,
  MENU_LIMITS,
  menuAddons,
  menuCategories,
  menuConfig,
  menuPairings,
  menuProducts,
  menuSignatures,
  pairingItems,
  priceOptions,
  productAddons,
  productRelated,
} from "../schema/_index.ts";
import { uploadImage } from "../util/r2.ts";
import { parseCliCommand, type CommandSpec } from "./util/cli-args.ts";
import { ScriptError } from "./util/error-shape.ts";
import {
  parseMenuWorkbook,
  writeMenuTemplateWorkbook,
  type ParsedMenuWorkbook,
} from "./util/menu-excel.ts";

const DEFAULT_TEMPLATE_PATH = "backend/templates/menu-template.xlsx";

const USAGE = `npm run menu -- <command>

Commands:
  help
  init <clientId> [options]    Create an empty menu configuration for a client
  import <clientId> [options]  Seed a client's full menu from an Excel (.xlsx) workbook
  template [options]           Generate a fresh menu Excel template (.xlsx)

Options for init:
  --currency <value>           Required. Currency code or symbol (1–${MENU_LIMITS.currency.max} characters)

Options for import:
  --file <path>                Required. Path to the .xlsx menu workbook
  --replace                    Overwrite the client's existing menu if one already exists

Options for template:
  --out <path>                 Output .xlsx path (default "${DEFAULT_TEMPLATE_PATH}")
  --empty                      Omit sample rows and generate blank headers + live formulas

Quote values that contain spaces.`;

const COMMANDS = {
  help: {
    args: 0,
    options: {},
  },
  init: {
    args: 1,
    options: {
      currency: { type: "string" },
    },
  },
  import: {
    args: 1,
    options: {
      file: { type: "string" },
      replace: { type: "boolean" },
    },
  },
  template: {
    args: 0,
    options: {
      out: { type: "string" },
      empty: { type: "boolean" },
    },
  },
} satisfies Record<string, CommandSpec>;

const EXIT_CODE = {
  success: 0,
  noCommand: 101,
  invalidOptions: 102,
  unknownCommand: 103,
  wrongArguments: 104,
  invalidCurrency: 201,
  clientNotFound: 202,
  menuAlreadyExists: 203,
  invalidFile: 204,
  invalidWorkbook: 205,
  unexpectedError: 301,
} as const;

const PG_UNIQUE_VIOLATION = "23505";
const PG_FOREIGN_KEY_VIOLATION = "23503";

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbExecutor = typeof db | DbTransaction;

class Validate {
  static currency(raw: string | undefined): string {
    if (raw === undefined) {
      throw new ScriptError(
        "init requires --currency <value>.",
        EXIT_CODE.invalidCurrency
      );
    }

    const result = currencySchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid --currency "${raw}". Use 1–${MENU_LIMITS.currency.max} characters.`,
        EXIT_CODE.invalidCurrency,
        { value: raw, error: result.error }
      );
    }
    return result.data;
  }

  static filePath(raw: string | undefined): string {
    if (raw === undefined || raw.trim() === "") {
      throw new ScriptError(
        "import requires --file <path>.",
        EXIT_CODE.invalidFile
      );
    }
    return raw.trim();
  }
}

class MenuScriptRepository {
  static async clientExists(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<boolean> {
    if (clientId.includes("\0")) {
      return false;
    }
    const [row] = await executor
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);
    return row !== undefined;
  }

  static async exists(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const [row] = await executor
      .select({ clientId: menuConfig.clientId })
      .from(menuConfig)
      .where(eq(menuConfig.clientId, clientId))
      .limit(1);
    return row !== undefined;
  }

  static async insertConfig(clientId: string, currency: string): Promise<void> {
    await db.insert(menuConfig).values({ clientId, currency });
  }

  static async saveWorkbook(
    clientId: string,
    parsed: ParsedMenuWorkbook,
    replace: boolean
  ): Promise<void> {
    await db.transaction(async (tx) => {
      const alreadyExists = await MenuScriptRepository.exists(clientId, tx);
      if (alreadyExists && !replace) {
        throw new ScriptError(
          `Menu config already exists for client "${clientId}". Add --replace to overwrite it.`,
          EXIT_CODE.menuAlreadyExists,
          { clientId }
        );
      }

      if (alreadyExists && replace) {
        await tx.delete(menuConfig).where(eq(menuConfig.clientId, clientId));
      }

      let popupImageUrl: string | null = null;
      if (parsed.config.popupImage.kind === "url") {
        popupImageUrl = parsed.config.popupImage.url;
      } else if (parsed.config.popupImage.kind === "local") {
        popupImageUrl = await uploadImage(
          `${clientId}/popup.webp`,
          parsed.config.popupImage.webpBuffer,
          "image/webp"
        );
      }

      await tx.insert(menuConfig).values({
        clientId,
        currency: parsed.config.currency,
        popupEnabled: parsed.config.popupEnabled,
        popupImage: popupImageUrl,
        popupDelaySeconds: parsed.config.popupDelaySeconds,
        updatedAt: new Date(),
      });

      const categoryIdByKey = new Map<string, number>();
      if (parsed.categories.length > 0) {
        const insertedCategories = await tx
          .insert(menuCategories)
          .values(
            parsed.categories.map((cat) => ({
              clientId,
              nameEn: cat.nameEn,
              nameAr: cat.nameAr,
              sortOrder: cat.sortOrder,
            }))
          )
          .returning({ id: menuCategories.id });

        parsed.categories.forEach((cat, idx) => {
          categoryIdByKey.set(cat.key, insertedCategories[idx].id);
        });
      }

      const productIdByKey = new Map<string, number>();
      if (parsed.products.length > 0) {
        const insertedProducts = await tx
          .insert(menuProducts)
          .values(
            parsed.products.map((prod) => ({
              clientId,
              categoryId: categoryIdByKey.get(prod.categoryKey)!,
              nameEn: prod.nameEn,
              nameAr: prod.nameAr,
              descriptionEn: prod.descriptionEn,
              descriptionAr: prod.descriptionAr,
              image: prod.image.kind === "url" ? prod.image.url : "",
              availability: prod.availability,
              badge: prod.badge,
              isSinglePrice: prod.isSinglePrice,
              sortOrder: prod.sortOrder,
            }))
          )
          .returning({ id: menuProducts.id });

        for (let idx = 0; idx < parsed.products.length; idx++) {
          const prod = parsed.products[idx];
          const productId = insertedProducts[idx].id;
          productIdByKey.set(prod.key, productId);

          if (prod.image.kind === "local") {
            const publicUrl = await uploadImage(
              `${clientId}/products/${productId}.webp`,
              prod.image.webpBuffer,
              "image/webp"
            );
            await tx
              .update(menuProducts)
              .set({ image: publicUrl })
              .where(
                and(
                  eq(menuProducts.clientId, clientId),
                  eq(menuProducts.id, productId)
                )
              );
          }
        }
      }

      if (parsed.priceOptions.length > 0) {
        await tx.insert(priceOptions).values(
          parsed.priceOptions.map((opt) => ({
            productId: productIdByKey.get(opt.productKey)!,
            nameEn: opt.nameEn,
            nameAr: opt.nameAr,
            price: opt.price,
            discount: opt.discount,
            sortOrder: opt.sortOrder,
          }))
        );
      }

      const addonIdByKey = new Map<string, number>();
      if (parsed.addons.length > 0) {
        const insertedAddons = await tx
          .insert(menuAddons)
          .values(
            parsed.addons.map((addon) => ({
              clientId,
              nameEn: addon.nameEn,
              nameAr: addon.nameAr,
              price: addon.price,
            }))
          )
          .returning({ id: menuAddons.id });

        parsed.addons.forEach((addon, idx) => {
          addonIdByKey.set(addon.key, insertedAddons[idx].id);
        });
      }

      if (parsed.productAddons.length > 0) {
        await tx.insert(productAddons).values(
          parsed.productAddons.map((link) => ({
            productId: productIdByKey.get(link.productKey)!,
            addonId: addonIdByKey.get(link.addonKey)!,
            isBaristaWay: link.isBaristaWay,
            sortOrder: link.sortOrder,
          }))
        );
      }

      if (parsed.relatedProducts.length > 0) {
        await tx.insert(productRelated).values(
          parsed.relatedProducts.map((rel) => ({
            productId: productIdByKey.get(rel.productKey)!,
            relatedProductId: productIdByKey.get(rel.relatedProductKey)!,
            sortOrder: rel.sortOrder,
          }))
        );
      }

      if (parsed.signatures.length > 0) {
        await tx.insert(menuSignatures).values(
          parsed.signatures.map((sig) => ({
            clientId,
            productId: productIdByKey.get(sig.productKey)!,
            sortOrder: sig.sortOrder,
          }))
        );
      }

      if (parsed.pairings.length > 0) {
        const insertedPairings = await tx
          .insert(menuPairings)
          .values(
            parsed.pairings.map((pairing) => ({
              clientId,
              price: pairing.price,
              discount: pairing.discount,
              sortOrder: pairing.sortOrder,
            }))
          )
          .returning({ id: menuPairings.id });

        const allPairingItems = parsed.pairings.flatMap((pairing, pIdx) =>
          pairing.itemProductKeys.map((prodKey, itemIdx) => ({
            pairingId: insertedPairings[pIdx].id,
            productId: productIdByKey.get(prodKey)!,
            sortOrder: itemIdx,
          }))
        );
        if (allPairingItems.length > 0) {
          await tx.insert(pairingItems).values(allPairingItems);
        }
      }
    });
  }
}

async function init(
  clientId: string,
  rawCurrency: string | undefined
): Promise<void> {
  const currency = Validate.currency(rawCurrency);

  if (!(await MenuScriptRepository.clientExists(clientId))) {
    throw new ScriptError(`No client "${clientId}"`, EXIT_CODE.clientNotFound, {
      clientId,
    });
  }

  if (await MenuScriptRepository.exists(clientId)) {
    throw new ScriptError(
      `Menu config already exists for client "${clientId}"`,
      EXIT_CODE.menuAlreadyExists,
      { clientId }
    );
  }

  try {
    await MenuScriptRepository.insertConfig(clientId, currency);
  } catch (error) {
    const pgError = error instanceof DrizzleQueryError ? error.cause : error;
    if (pgError instanceof pg.DatabaseError) {
      if (pgError.code === PG_UNIQUE_VIOLATION) {
        throw new ScriptError(
          `Menu config already exists for client "${clientId}"`,
          EXIT_CODE.menuAlreadyExists,
          error
        );
      }
      if (pgError.code === PG_FOREIGN_KEY_VIOLATION) {
        throw new ScriptError(
          `No client "${clientId}"`,
          EXIT_CODE.clientNotFound,
          error
        );
      }
    }
    throw error;
  }

  console.log(`Initialized menu for "${clientId}" (currency: ${currency})`);
}

async function importWorkbook(
  clientId: string,
  rawFilePath: string | undefined,
  replace: boolean
): Promise<void> {
  const filePath = Validate.filePath(rawFilePath);
  const parsed = await parseMenuWorkbook(filePath, {
    invalidFile: EXIT_CODE.invalidFile,
    invalidWorkbook: EXIT_CODE.invalidWorkbook,
  });

  if (!(await MenuScriptRepository.clientExists(clientId))) {
    throw new ScriptError(`No client "${clientId}"`, EXIT_CODE.clientNotFound, {
      clientId,
    });
  }

  if (!replace && (await MenuScriptRepository.exists(clientId))) {
    throw new ScriptError(
      `Menu config already exists for client "${clientId}". Add --replace to overwrite it.`,
      EXIT_CODE.menuAlreadyExists,
      { clientId }
    );
  }

  await MenuScriptRepository.saveWorkbook(clientId, parsed, replace);

  console.log(
    `Imported menu for "${clientId}" (currency: ${parsed.config.currency}):`
  );
  console.table({
    categories: parsed.categories.length,
    products: parsed.products.length,
    priceOptions: parsed.priceOptions.length,
    addons: parsed.addons.length,
    productAddons: parsed.productAddons.length,
    relatedProducts: parsed.relatedProducts.length,
    signatures: parsed.signatures.length,
    pairings: parsed.pairings.length,
  });
}

async function generateTemplate(
  rawOutPath: string | undefined,
  empty: boolean
): Promise<void> {
  const outPath = path.resolve(rawOutPath?.trim() || DEFAULT_TEMPLATE_PATH);
  await writeMenuTemplateWorkbook(outPath, { includeSampleData: !empty });
  console.log(`Generated menu Excel template at "${outPath}"`);
}

async function main(): Promise<number> {
  const { command, positionals, values } = parseCliCommand(COMMANDS, EXIT_CODE);

  switch (command) {
    case "help": {
      console.log(USAGE);
      return EXIT_CODE.success;
    }

    case "init": {
      const [clientId] = positionals;
      const currency = values["currency"] as string | undefined;
      await init(clientId, currency);
      return EXIT_CODE.success;
    }

    case "import": {
      const [clientId] = positionals;
      const file = values["file"] as string | undefined;
      const replace = Boolean(values["replace"]);
      await importWorkbook(clientId, file, replace);
      return EXIT_CODE.success;
    }

    case "template": {
      const out = values["out"] as string | undefined;
      const empty = Boolean(values["empty"]);
      await generateTemplate(out, empty);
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
