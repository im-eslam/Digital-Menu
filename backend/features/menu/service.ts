import { and, asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { fail, ok, type Result } from "../../common/results.ts";
import { db } from "../../db.ts";
import {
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
import type {
  MenuCategoryDto,
  MenuDto,
  MenuPairingDto,
  MenuPriceOptionDto,
  MenuProductAddOnDto,
  MenuProductDto,
} from "./dtos/menu-read-dto.ts";
import { MenuErrors } from "./errors.ts";

export type MenuConfigRow = typeof menuConfig.$inferSelect;

export interface ClientConfigRow {
  readonly isActive: boolean;
  readonly config: MenuConfigRow | null;
}

type ProductRow = Awaited<
  ReturnType<typeof MenuRepository.listProducts>
>[number];
type PriceOptionRow = Awaited<
  ReturnType<typeof MenuRepository.listPriceOptions>
>[number];
type AddOnRow = Awaited<ReturnType<typeof MenuRepository.listAddOns>>[number];
type RelatedRow = Awaited<
  ReturnType<typeof MenuRepository.listRelated>
>[number];
type PairingRow = Awaited<
  ReturnType<typeof MenuRepository.listPairings>
>[number];
type CategoryRow = Awaited<
  ReturnType<typeof MenuRepository.listCategories>
>[number];

interface MenuRows {
  readonly categories: CategoryRow[];
  readonly products: ProductRow[];
  readonly priceOptions: PriceOptionRow[];
  readonly addOns: AddOnRow[];
  readonly related: RelatedRow[];
  readonly pairings: PairingRow[];
}

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const items = map.get(key);
  if (items) {
    items.push(value);
  } else {
    map.set(key, [value]);
  }
}

/**
 * Pure data access. Every list is already restricted to `clientId` on every
 * table it touches, so nothing from another client can leak into the result.
 */
class MenuRepository {
  static async findClientWithConfig(
    clientId: string
  ): Promise<ClientConfigRow | null> {
    const [row] = await db
      .select({ isActive: clients.isActive, config: menuConfig })
      .from(clients)
      .leftJoin(menuConfig, eq(menuConfig.clientId, clients.id))
      .where(eq(clients.id, clientId))
      .limit(1);

    return row ?? null;
  }

  static async listCategories(clientId: string) {
    return db
      .select({
        id: menuCategories.id,
        nameEn: menuCategories.nameEn,
        nameAr: menuCategories.nameAr,
      })
      .from(menuCategories)
      .where(eq(menuCategories.clientId, clientId))
      .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.id));
  }

  /** Products plus their signature rank (null when not a signature). */
  static async listProducts(clientId: string) {
    return db
      .select({
        id: menuProducts.id,
        categoryId: menuProducts.categoryId,
        nameEn: menuProducts.nameEn,
        nameAr: menuProducts.nameAr,
        descriptionEn: menuProducts.descriptionEn,
        descriptionAr: menuProducts.descriptionAr,
        image: menuProducts.image,
        availability: menuProducts.availability,
        badge: menuProducts.badge,
        signatureSortOrder: menuSignatures.sortOrder,
      })
      .from(menuProducts)
      .leftJoin(
        menuSignatures,
        and(
          eq(menuSignatures.productId, menuProducts.id),
          eq(menuSignatures.clientId, clientId)
        )
      )
      .where(eq(menuProducts.clientId, clientId))
      .orderBy(asc(menuProducts.sortOrder), asc(menuProducts.id));
  }

  static async listPriceOptions(clientId: string) {
    return db
      .select({
        productId: priceOptions.productId,
        id: priceOptions.id,
        nameEn: priceOptions.nameEn,
        nameAr: priceOptions.nameAr,
        price: priceOptions.price,
        discount: priceOptions.discount,
        final: priceOptions.final,
      })
      .from(priceOptions)
      .innerJoin(menuProducts, eq(priceOptions.productId, menuProducts.id))
      .where(eq(menuProducts.clientId, clientId))
      .orderBy(asc(priceOptions.sortOrder), asc(priceOptions.id));
  }

  static async listAddOns(clientId: string) {
    return db
      .select({
        productId: productAddons.productId,
        id: menuAddons.id,
        nameEn: menuAddons.nameEn,
        nameAr: menuAddons.nameAr,
        price: menuAddons.price,
        isBaristaWay: productAddons.isBaristaWay,
      })
      .from(productAddons)
      .innerJoin(menuProducts, eq(productAddons.productId, menuProducts.id))
      .innerJoin(menuAddons, eq(productAddons.addonId, menuAddons.id))
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          eq(menuAddons.clientId, clientId)
        )
      )
      .orderBy(asc(productAddons.sortOrder), asc(menuAddons.id));
  }

  static async listRelated(clientId: string) {
    const relatedProducts = alias(menuProducts, "related_products");

    return db
      .select({
        productId: productRelated.productId,
        relatedProductId: productRelated.relatedProductId,
      })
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

  /** One row per pairing item; `productId` is null for a pairing with no valid items. */
  static async listPairings(clientId: string) {
    return db
      .select({
        id: menuPairings.id,
        price: menuPairings.price,
        discount: menuPairings.discount,
        final: menuPairings.final,
        productId: menuProducts.id,
      })
      .from(menuPairings)
      .leftJoin(pairingItems, eq(pairingItems.pairingId, menuPairings.id))
      .leftJoin(
        menuProducts,
        and(
          eq(pairingItems.productId, menuProducts.id),
          eq(menuProducts.clientId, clientId)
        )
      )
      .where(eq(menuPairings.clientId, clientId))
      .orderBy(
        asc(menuPairings.sortOrder),
        asc(menuPairings.id),
        asc(pairingItems.sortOrder),
        asc(pairingItems.productId)
      );
  }
}

/** Pure row -> DTO assembly: no I/O, no decisions about the client. */
class MenuAssembler {
  static assemble(config: MenuConfigRow, rows: MenuRows): MenuDto {
    const pricingByProduct = new Map<number, MenuPriceOptionDto[]>();
    for (const row of rows.priceOptions) {
      pushTo(pricingByProduct, row.productId, {
        id: row.id,
        name:
          row.nameEn === null && row.nameAr === null
            ? null
            : { en: row.nameEn, ar: row.nameAr },
        pricing: {
          price: row.price,
          discount: row.discount,
          final: row.final,
        },
      });
    }

    const addOnsByProduct = new Map<number, MenuProductAddOnDto[]>();
    for (const row of rows.addOns) {
      pushTo(addOnsByProduct, row.productId, {
        id: row.id,
        name: { en: row.nameEn, ar: row.nameAr },
        price: row.price,
        isBaristaWay: row.isBaristaWay,
      });
    }

    const relatedByProduct = new Map<number, number[]>();
    for (const row of rows.related) {
      pushTo(relatedByProduct, row.productId, row.relatedProductId);
    }

    const products: Record<number, MenuProductDto> = {};
    const productIdsByCategory = new Map<number, number[]>();
    const signatures: { id: number; order: number }[] = [];

    for (const row of rows.products) {
      products[row.id] = {
        id: row.id,
        categoryId: row.categoryId,
        name: { en: row.nameEn, ar: row.nameAr },
        description: { en: row.descriptionEn, ar: row.descriptionAr },
        image: row.image,
        availability: row.availability,
        badge: row.badge,
        pricing: pricingByProduct.get(row.id) ?? [],
        addOns: addOnsByProduct.get(row.id) ?? [],
        oftenOrderedWith: relatedByProduct.get(row.id) ?? [],
      };
      pushTo(productIdsByCategory, row.categoryId, row.id);
      if (row.signatureSortOrder !== null) {
        signatures.push({ id: row.id, order: row.signatureSortOrder });
      }
    }

    const categories: MenuCategoryDto[] = rows.categories.map((row) => ({
      id: row.id,
      name: { en: row.nameEn, ar: row.nameAr },
      products: productIdsByCategory.get(row.id) ?? [],
    }));

    const pairingsById = new Map<
      number,
      { dto: MenuPairingDto; items: number[] }
    >();
    for (const row of rows.pairings) {
      let entry = pairingsById.get(row.id);
      if (!entry) {
        const items: number[] = [];
        entry = {
          items,
          dto: {
            id: row.id,
            items,
            pricing: {
              price: row.price,
              discount: row.discount,
              final: row.final,
            },
          },
        };
        pairingsById.set(row.id, entry);
      }
      if (row.productId !== null) {
        entry.items.push(row.productId);
      }
    }
    const pairings = [...pairingsById.values()]
      .filter((entry) => entry.items.length > 0)
      .map((entry) => entry.dto);

    return {
      updatedAt: config.updatedAt.toISOString(),
      currency: config.currency,
      categories,
      products,
      signatures: signatures
        .sort((a, b) => a.order - b.order || a.id - b.id)
        .map((s) => s.id),
      pairings,
      popup: {
        enabled: config.popupEnabled,
        image: config.popupImage,
        delaySeconds: config.popupDelaySeconds,
      },
    };
  }
}

export class MenuService {
  static async getMenu(clientId: string): Promise<Result<MenuDto>> {
    const client = await MenuRepository.findClientWithConfig(clientId);
    if (!client) {
      return fail(MenuErrors.ClientNotFound, `client ${clientId} not found`);
    }
    if (!client.isActive) {
      return fail(MenuErrors.ClientInactive, `client ${clientId} inactive`);
    }
    if (!client.config) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientId}`
      );
    }

    const [categories, products, priceOptionRows, addOns, related, pairings] =
      await Promise.all([
        MenuRepository.listCategories(clientId),
        MenuRepository.listProducts(clientId),
        MenuRepository.listPriceOptions(clientId),
        MenuRepository.listAddOns(clientId),
        MenuRepository.listRelated(clientId),
        MenuRepository.listPairings(clientId),
      ]);

    return ok(
      MenuAssembler.assemble(client.config, {
        categories,
        products,
        priceOptions: priceOptionRows,
        addOns,
        related,
        pairings,
      })
    );
  }
}
