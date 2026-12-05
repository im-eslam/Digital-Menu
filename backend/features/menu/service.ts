import { and, asc, eq } from "drizzle-orm";
import { fail, ok, type Result } from "../../common/results.ts";
import { db } from "../../data/db.ts";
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
} from "../../data/schema.ts";
import type {
  Availability,
  Badge,
  MenuCategoryDto,
  MenuDto,
  MenuPairingDto,
  MenuPriceDto,
  MenuPriceOptionDto,
  MenuProductAddOnDto,
  MenuProductDto,
} from "./dtos/menu-read-dto.ts";
import { MenuErrors } from "./errors.ts";

type CategoryRow = typeof menuCategories.$inferSelect;
type ProductRow = typeof menuProducts.$inferSelect;
type PairingRow = typeof menuPairings.$inferSelect;

class MenuAssembler {
  static async buildPriceOptions(
    productId: number
  ): Promise<MenuPriceOptionDto[]> {
    const rows = await db
      .select()
      .from(priceOptions)
      .where(eq(priceOptions.productId, productId))
      .orderBy(asc(priceOptions.sortOrder), asc(priceOptions.id));

    return rows.map((row) => ({
      id: row.id,
      name:
        row.nameEn === null && row.nameAr === null
          ? null
          : { en: row.nameEn, ar: row.nameAr },
      pricing: MenuAssembler.toPrice(row.price, row.discount, row.final),
    }));
  }

  static async buildAddOns(
    clientSlug: string,
    productId: number
  ): Promise<MenuProductAddOnDto[]> {
    const rows = await db
      .select({
        id: menuAddons.id,
        nameEn: menuAddons.nameEn,
        nameAr: menuAddons.nameAr,
        price: menuAddons.price,
        isBaristaWay: productAddons.isBaristaWay,
      })
      .from(productAddons)
      .innerJoin(menuAddons, eq(productAddons.addonId, menuAddons.id))
      .where(
        and(
          eq(productAddons.productId, productId),
          eq(menuAddons.clientSlug, clientSlug)
        )
      )
      .orderBy(asc(productAddons.sortOrder), asc(menuAddons.id));

    return rows.map((row) => ({
      id: row.id,
      name: { en: row.nameEn, ar: row.nameAr },
      price: row.price,
      isBaristaWay: row.isBaristaWay,
    }));
  }

  static async buildRelatedProductIds(
    productId: number,
    validProductIds: ReadonlySet<number>
  ): Promise<number[]> {
    const rows = await db
      .select({ relatedProductId: productRelated.relatedProductId })
      .from(productRelated)
      .where(eq(productRelated.productId, productId))
      .orderBy(
        asc(productRelated.sortOrder),
        asc(productRelated.relatedProductId)
      );

    return rows
      .map((row) => row.relatedProductId)
      .filter((id) => validProductIds.has(id));
  }

  static async buildProduct(
    product: ProductRow,
    validProductIds: ReadonlySet<number>
  ): Promise<MenuProductDto> {
    const [pricing, addOns, oftenOrderedWith] = await Promise.all([
      MenuAssembler.buildPriceOptions(product.id),
      MenuAssembler.buildAddOns(product.clientSlug, product.id),
      MenuAssembler.buildRelatedProductIds(product.id, validProductIds),
    ]);

    return {
      id: product.id,
      name: { en: product.nameEn, ar: product.nameAr },
      description: { en: product.descriptionEn, ar: product.descriptionAr },
      image: product.image,
      availability: MenuAssembler.toAvailability(product.availability),
      badge: MenuAssembler.toBadge(product.badge),
      pricing,
      addOns,
      oftenOrderedWith,
    };
  }

  static buildCategory(
    category: CategoryRow,
    productRows: readonly ProductRow[]
  ): MenuCategoryDto {
    return {
      id: category.id,
      name: { en: category.nameEn, ar: category.nameAr },
      products: productRows
        .filter((product) => product.categoryId === category.id)
        .map((product) => product.id),
    };
  }

  static async buildPairing(
    pairing: PairingRow,
    validProductIds: ReadonlySet<number>
  ): Promise<MenuPairingDto> {
    const itemRows = await db
      .select({ productId: pairingItems.productId })
      .from(pairingItems)
      .where(eq(pairingItems.pairingId, pairing.id))
      .orderBy(asc(pairingItems.sortOrder), asc(pairingItems.productId));

    return {
      id: pairing.id,
      items: itemRows
        .map((row) => row.productId)
        .filter((id) => validProductIds.has(id)),
      pricing: MenuAssembler.toPrice(
        pairing.price,
        pairing.discount,
        pairing.final
      ),
    };
  }

  private static toPrice(
    price: number,
    discount: number,
    final: number | null
  ): MenuPriceDto {
    return {
      price,
      discount,
      final: final ?? price - discount,
    };
  }

  private static toAvailability(value: string): Availability {
    return value === "out_of_stock" ? "out_of_stock" : "in_stock";
  }

  private static toBadge(value: string | null): Badge | null {
    if (value === "new" || value === "top") {
      return value;
    }
    return null;
  }
}

export class MenuService {
  static async getMenu(clientSlug: string): Promise<Result<MenuDto>> {
    const [[client], [config]] = await Promise.all([
      db
        .select({ isActive: clients.isActive })
        .from(clients)
        .where(eq(clients.slug, clientSlug))
        .limit(1),
      db
        .select()
        .from(menuConfig)
        .where(eq(menuConfig.clientSlug, clientSlug))
        .limit(1),
    ]);

    if (!client) {
      return fail(MenuErrors.ClientNotFound, `client ${clientSlug} not found`);
    }
    if (!client.isActive) {
      return fail(MenuErrors.ClientInactive, `client ${clientSlug} inactive`);
    }
    if (!config) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientSlug}`
      );
    }

    const [productRows, categoryRows, pairingRows, signatureRows] =
      await Promise.all([
        db
          .select()
          .from(menuProducts)
          .where(eq(menuProducts.clientSlug, clientSlug))
          .orderBy(asc(menuProducts.sortOrder), asc(menuProducts.id)),
        db
          .select()
          .from(menuCategories)
          .where(eq(menuCategories.clientSlug, clientSlug))
          .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.id)),
        db
          .select()
          .from(menuPairings)
          .where(eq(menuPairings.clientSlug, clientSlug))
          .orderBy(asc(menuPairings.sortOrder), asc(menuPairings.id)),
        db
          .select({ productId: menuSignatures.productId })
          .from(menuSignatures)
          .where(eq(menuSignatures.clientSlug, clientSlug))
          .orderBy(
            asc(menuSignatures.sortOrder),
            asc(menuSignatures.productId)
          ),
      ]);

    const validProductIds = new Set(productRows.map((product) => product.id));

    const [builtProducts, pairings] = await Promise.all([
      Promise.all(
        productRows.map((product) =>
          MenuAssembler.buildProduct(product, validProductIds)
        )
      ),
      Promise.all(
        pairingRows.map((pairing) =>
          MenuAssembler.buildPairing(pairing, validProductIds)
        )
      ),
    ]);

    const products: Record<number, MenuProductDto> = {};
    for (const product of builtProducts) {
      products[product.id] = product;
    }

    const categories = categoryRows.map((category) =>
      MenuAssembler.buildCategory(category, productRows)
    );

    const signatures = signatureRows
      .map((row) => row.productId)
      .filter((id) => validProductIds.has(id));

    return ok({
      updatedAt: config.updatedAt.toISOString(),
      currency: config.currency,
      products,
      categories,
      signatures,
      pairings,
      popup: {
        enabled: config.popupEnabled,
        image: config.popupImage,
        delaySeconds: config.popupDelaySeconds,
      },
    });
  }
}
