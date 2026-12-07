import { and, asc, eq, getTableColumns } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { fail, ok, type Result } from "../../common/results.ts";
import { db } from "../../db.ts";
import {
  CLIENT_LIMITS,
  clients,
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
} from "../../schema/_index.ts";
import type { MenuDto } from "./dtos/menu-read-dto.ts";
import { MenuErrors } from "./errors.ts";

type ClientRow = typeof clients.$inferSelect;
type ConfigRow = typeof menuConfig.$inferSelect;
type CategoryRow = typeof menuCategories.$inferSelect;
type ProductRow = typeof menuProducts.$inferSelect;
type PriceOptionRow = typeof priceOptions.$inferSelect;
type AddOnRow = typeof menuAddons.$inferSelect;
type ProductAddOnRow = typeof productAddons.$inferSelect;
type ProductRelatedRow = typeof productRelated.$inferSelect;
type SignatureRow = typeof menuSignatures.$inferSelect;
type PairingRow = typeof menuPairings.$inferSelect;
type PairingItemRow = typeof pairingItems.$inferSelect;

/**
 * Pure data access: one method per table, each returning that table's plain
 * rows for one client, already in display order.
 */
class MenuRepository {
  static async findClient(clientId: string): Promise<ClientRow | null> {
    const [row] = await db
      .select()
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);
    return row ?? null;
  }

  static async findConfig(clientId: string): Promise<ConfigRow | null> {
    const [row] = await db
      .select()
      .from(menuConfig)
      .where(eq(menuConfig.clientId, clientId))
      .limit(1);
    return row ?? null;
  }

  static async listCategories(clientId: string): Promise<CategoryRow[]> {
    return db
      .select()
      .from(menuCategories)
      .where(eq(menuCategories.clientId, clientId))
      .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.id));
  }

  static async listProducts(clientId: string): Promise<ProductRow[]> {
    return db
      .select()
      .from(menuProducts)
      .where(eq(menuProducts.clientId, clientId))
      .orderBy(asc(menuProducts.sortOrder), asc(menuProducts.id));
  }

  static async listPriceOptions(clientId: string): Promise<PriceOptionRow[]> {
    return db
      .select(getTableColumns(priceOptions))
      .from(priceOptions)
      .innerJoin(menuProducts, eq(priceOptions.productId, menuProducts.id))
      .where(eq(menuProducts.clientId, clientId))
      .orderBy(asc(priceOptions.sortOrder), asc(priceOptions.id));
  }

  static async listAddOns(clientId: string): Promise<AddOnRow[]> {
    return db
      .select()
      .from(menuAddons)
      .where(eq(menuAddons.clientId, clientId))
      .orderBy(asc(menuAddons.id));
  }

  static async listProductAddOns(clientId: string): Promise<ProductAddOnRow[]> {
    return db
      .select(getTableColumns(productAddons))
      .from(productAddons)
      .innerJoin(menuProducts, eq(productAddons.productId, menuProducts.id))
      .innerJoin(menuAddons, eq(productAddons.addonId, menuAddons.id))
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          eq(menuAddons.clientId, clientId)
        )
      )
      .orderBy(asc(productAddons.sortOrder), asc(productAddons.addonId));
  }

  static async listProductRelated(
    clientId: string
  ): Promise<ProductRelatedRow[]> {
    const relatedProducts = alias(menuProducts, "related_products");
    return db
      .select(getTableColumns(productRelated))
      .from(productRelated)
      .innerJoin(menuProducts, eq(productRelated.productId, menuProducts.id))
      .innerJoin(
        relatedProducts,
        eq(productRelated.relatedProductId, relatedProducts.id)
      )
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          eq(relatedProducts.clientId, clientId)
        )
      )
      .orderBy(
        asc(productRelated.sortOrder),
        asc(productRelated.relatedProductId)
      );
  }

  static async listSignatures(clientId: string): Promise<SignatureRow[]> {
    return db
      .select(getTableColumns(menuSignatures))
      .from(menuSignatures)
      .innerJoin(menuProducts, eq(menuSignatures.productId, menuProducts.id))
      .where(
        and(
          eq(menuSignatures.clientId, clientId),
          eq(menuProducts.clientId, clientId)
        )
      )
      .orderBy(asc(menuSignatures.sortOrder), asc(menuSignatures.productId));
  }

  static async listPairings(clientId: string): Promise<PairingRow[]> {
    return db
      .select()
      .from(menuPairings)
      .where(eq(menuPairings.clientId, clientId))
      .orderBy(asc(menuPairings.sortOrder), asc(menuPairings.id));
  }

  static async listPairingItems(clientId: string): Promise<PairingItemRow[]> {
    return db
      .select(getTableColumns(pairingItems))
      .from(pairingItems)
      .innerJoin(menuPairings, eq(pairingItems.pairingId, menuPairings.id))
      .innerJoin(menuProducts, eq(pairingItems.productId, menuProducts.id))
      .where(
        and(
          eq(menuPairings.clientId, clientId),
          eq(menuProducts.clientId, clientId)
        )
      )
      .orderBy(asc(pairingItems.sortOrder), asc(pairingItems.productId));
  }
}

/**
 * Fills an empty `MenuDto` one section at a time. Each method maps one
 * table's rows into the DTO and does nothing else.
 */
class MenuAssembler {
  static fillConfig(menu: MenuDto, config: ConfigRow): void {
    menu.updatedAt = config.updatedAt.toISOString();
    menu.currency = config.currency;
    menu.popup = {
      enabled: config.popupEnabled,
      image: config.popupImage,
      delaySeconds: config.popupDelaySeconds,
    };
  }

  static fillCategories(menu: MenuDto, rows: CategoryRow[]): void {
    for (const row of rows) {
      menu.categories.push({
        id: row.id,
        name: { en: row.nameEn, ar: row.nameAr },
        products: [],
      });
    }
  }

  static fillProducts(menu: MenuDto, rows: ProductRow[]): void {
    for (const row of rows) {
      menu.products[row.id] = {
        id: row.id,
        categoryId: row.categoryId,
        name: { en: row.nameEn, ar: row.nameAr },
        description: { en: row.descriptionEn, ar: row.descriptionAr },
        image: row.image,
        availability: row.availability,
        badge: row.badge,
        prices: [],
        addOns: [],
        oftenOrderedWith: [],
      };

      const category = menu.categories.find((c) => c.id === row.categoryId);
      category?.products.push(row.id);
    }
  }

  static fillPrices(menu: MenuDto, rows: PriceOptionRow[]): void {
    for (const row of rows) {
      const hasName = row.nameEn !== null || row.nameAr !== null;
      menu.products[row.productId]?.prices.push({
        id: row.id,
        name: hasName ? { en: row.nameEn ?? "", ar: row.nameAr ?? "" } : null,
        price: row.price,
        discount: row.discount,
        final: row.final,
      });
    }
  }

  static fillAddOns(menu: MenuDto, rows: AddOnRow[]): void {
    for (const row of rows) {
      menu.addOns[row.id] = {
        id: row.id,
        name: { en: row.nameEn, ar: row.nameAr },
        price: row.price,
      };
    }
  }

  static fillProductAddOns(menu: MenuDto, rows: ProductAddOnRow[]): void {
    for (const row of rows) {
      menu.products[row.productId]?.addOns.push({
        id: row.addonId,
        isBaristaWay: row.isBaristaWay,
      });
    }
  }

  static fillProductRelated(menu: MenuDto, rows: ProductRelatedRow[]): void {
    for (const row of rows) {
      menu.products[row.productId]?.oftenOrderedWith.push(row.relatedProductId);
    }
  }

  static fillSignatures(menu: MenuDto, rows: SignatureRow[]): void {
    for (const row of rows) {
      menu.signatures.push(row.productId);
    }
  }

  static fillPairings(
    menu: MenuDto,
    pairingRows: PairingRow[],
    itemRows: PairingItemRow[]
  ): void {
    for (const row of pairingRows) {
      const items = itemRows
        .filter((item) => item.pairingId === row.id)
        .map((item) => item.productId);

      if (items.length > 0) {
        menu.pairings.push({
          id: row.id,
          items,
          price: row.price,
          discount: row.discount,
          final: row.final,
        });
      }
    }
  }
}

export class MenuService {
  static async getMenu(clientId: string): Promise<Result<MenuDto>> {
    if (!MenuService.isValidClientId(clientId)) {
      return fail(MenuErrors.ClientNotFound, `client ${clientId} not found`);
    }

    const menu: MenuDto = {
      updatedAt: "",
      currency: "",
      popup: { enabled: false, image: null, delaySeconds: 0 },
      categories: [],
      products: {},
      addOns: {},
      signatures: [],
      pairings: [],
    };

    const client = await MenuRepository.findClient(clientId);
    if (!client) {
      return fail(MenuErrors.ClientNotFound, `client ${clientId} not found`);
    }
    if (!client.isActive) {
      return fail(MenuErrors.ClientInactive, `client ${clientId} inactive`);
    }

    const config = await MenuRepository.findConfig(clientId);
    if (!config) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientId}`
      );
    }

    const [
      categories,
      products,
      prices,
      addOns,
      productAddOns,
      productRelated,
      signatures,
      pairings,
      pairingItems,
    ] = await Promise.all([
      MenuRepository.listCategories(clientId),
      MenuRepository.listProducts(clientId),
      MenuRepository.listPriceOptions(clientId),
      MenuRepository.listAddOns(clientId),
      MenuRepository.listProductAddOns(clientId),
      MenuRepository.listProductRelated(clientId),
      MenuRepository.listSignatures(clientId),
      MenuRepository.listPairings(clientId),
      MenuRepository.listPairingItems(clientId),
    ]);

    MenuAssembler.fillConfig(menu, config);
    MenuAssembler.fillCategories(menu, categories);
    MenuAssembler.fillProducts(menu, products);
    MenuAssembler.fillPrices(menu, prices);
    MenuAssembler.fillAddOns(menu, addOns);
    MenuAssembler.fillProductAddOns(menu, productAddOns);
    MenuAssembler.fillProductRelated(menu, productRelated);
    MenuAssembler.fillSignatures(menu, signatures);
    MenuAssembler.fillPairings(menu, pairings, pairingItems);

    return ok(menu);
  }

  private static isValidClientId(id: string): boolean {
    return (
      id.length >= CLIENT_LIMITS.id.min &&
      id.length <= CLIENT_LIMITS.id.max &&
      CLIENT_LIMITS.id.pattern.test(id)
    );
  }
}
