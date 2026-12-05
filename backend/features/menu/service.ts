import { and, asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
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
  MenuCategoryDto,
  MenuDto,
  MenuPairingDto,
  MenuPopupDto,
  MenuPriceOptionDto,
  MenuProductAddOnDto,
  MenuProductDto,
} from "./dtos/menu-read-dto.ts";
import { MenuErrors } from "./errors.ts";

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const items = map.get(key);
  if (items) {
    items.push(value);
  } else {
    map.set(key, [value]);
  }
}

class MenuReader {
  static async readVerifiedConfig(clientSlug: string): Promise<
    Result<{
      updatedAt: string;
      currency: string;
      popup: MenuPopupDto;
    }>
  > {
    if (!clientSlug || clientSlug.includes("\0")) {
      return fail(MenuErrors.ClientNotFound, "invalid client slug");
    }

    const [row] = await db
      .select({
        isActive: clients.isActive,
        config: menuConfig,
      })
      .from(clients)
      .leftJoin(menuConfig, eq(menuConfig.clientSlug, clients.slug))
      .where(eq(clients.slug, clientSlug))
      .limit(1);

    if (!row) {
      return fail(MenuErrors.ClientNotFound, `client ${clientSlug} not found`);
    }
    if (!row.isActive) {
      return fail(MenuErrors.ClientInactive, `client ${clientSlug} inactive`);
    }
    if (!row.config) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientSlug}`
      );
    }

    return ok({
      updatedAt: row.config.updatedAt.toISOString(),
      currency: row.config.currency,
      popup: {
        enabled: row.config.popupEnabled,
        image: row.config.popupImage,
        delaySeconds: row.config.popupDelaySeconds,
      },
    });
  }

  static async readCatalog(clientSlug: string): Promise<{
    products: Record<number, MenuProductDto>;
    categories: MenuCategoryDto[];
  }> {
    const [
      categoryRows,
      productRows,
      pricingByProduct,
      addOnsByProduct,
      relatedByProduct,
    ] = await Promise.all([
      db
        .select({
          id: menuCategories.id,
          name: {
            en: menuCategories.nameEn,
            ar: menuCategories.nameAr,
          },
        })
        .from(menuCategories)
        .where(eq(menuCategories.clientSlug, clientSlug))
        .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.id)),
      db
        .select({
          id: menuProducts.id,
          categoryId: menuProducts.categoryId,
          name: {
            en: menuProducts.nameEn,
            ar: menuProducts.nameAr,
          },
          description: {
            en: menuProducts.descriptionEn,
            ar: menuProducts.descriptionAr,
          },
          image: menuProducts.image,
          availability: menuProducts.availability,
          badge: menuProducts.badge,
        })
        .from(menuProducts)
        .where(eq(menuProducts.clientSlug, clientSlug))
        .orderBy(asc(menuProducts.sortOrder), asc(menuProducts.id)),
      MenuReader.readPricingByProduct(clientSlug),
      MenuReader.readAddOnsByProduct(clientSlug),
      MenuReader.readRelatedByProduct(clientSlug),
    ]);

    const validProductIds = new Set(productRows.map((row) => row.id));
    const productIdsByCategory = new Map<number, number[]>();
    const products: Record<number, MenuProductDto> = {};

    for (const { categoryId, ...product } of productRows) {
      products[product.id] = {
        ...product,
        pricing: pricingByProduct.get(product.id) ?? [],
        addOns: addOnsByProduct.get(product.id) ?? [],
        oftenOrderedWith: (relatedByProduct.get(product.id) ?? []).filter(
          (id) => validProductIds.has(id)
        ),
      };
      pushTo(productIdsByCategory, categoryId, product.id);
    }

    const categories: MenuCategoryDto[] = categoryRows.map((row) => ({
      ...row,
      products: productIdsByCategory.get(row.id) ?? [],
    }));

    return { products, categories };
  }

  static async readPairings(clientSlug: string): Promise<MenuPairingDto[]> {
    const rows = await db
      .select({
        id: menuPairings.id,
        pricing: {
          price: menuPairings.price,
          discount: menuPairings.discount,
          final: menuPairings.final,
        },
        productId: menuProducts.id,
      })
      .from(menuPairings)
      .leftJoin(pairingItems, eq(pairingItems.pairingId, menuPairings.id))
      .leftJoin(
        menuProducts,
        and(
          eq(pairingItems.productId, menuProducts.id),
          eq(menuProducts.clientSlug, clientSlug)
        )
      )
      .where(eq(menuPairings.clientSlug, clientSlug))
      .orderBy(
        asc(menuPairings.sortOrder),
        asc(menuPairings.id),
        asc(pairingItems.sortOrder),
        asc(pairingItems.productId)
      );

    const pairingsById = new Map<
      number,
      { id: number; items: number[]; pricing: MenuPairingDto["pricing"] }
    >();

    for (const row of rows) {
      let pairing = pairingsById.get(row.id);
      if (!pairing) {
        pairing = { id: row.id, items: [], pricing: row.pricing };
        pairingsById.set(row.id, pairing);
      }
      if (row.productId !== null) {
        pairing.items.push(row.productId);
      }
    }

    return [...pairingsById.values()];
  }

  static async readSignatures(clientSlug: string): Promise<number[]> {
    const rows = await db
      .select({ productId: menuSignatures.productId })
      .from(menuSignatures)
      .innerJoin(menuProducts, eq(menuSignatures.productId, menuProducts.id))
      .where(
        and(
          eq(menuSignatures.clientSlug, clientSlug),
          eq(menuProducts.clientSlug, clientSlug)
        )
      )
      .orderBy(asc(menuSignatures.sortOrder), asc(menuSignatures.productId));

    return rows.map((row) => row.productId);
  }

  private static async readPricingByProduct(
    clientSlug: string
  ): Promise<Map<number, MenuPriceOptionDto[]>> {
    const rows = await db
      .select({
        productId: priceOptions.productId,
        id: priceOptions.id,
        nameEn: priceOptions.nameEn,
        nameAr: priceOptions.nameAr,
        pricing: {
          price: priceOptions.price,
          discount: priceOptions.discount,
          final: priceOptions.final,
        },
      })
      .from(priceOptions)
      .innerJoin(menuProducts, eq(priceOptions.productId, menuProducts.id))
      .where(eq(menuProducts.clientSlug, clientSlug))
      .orderBy(asc(priceOptions.sortOrder), asc(priceOptions.id));

    const pricingByProduct = new Map<number, MenuPriceOptionDto[]>();
    for (const row of rows) {
      pushTo(pricingByProduct, row.productId, {
        id: row.id,
        name:
          row.nameEn === null && row.nameAr === null
            ? null
            : { en: row.nameEn, ar: row.nameAr },
        pricing: row.pricing,
      });
    }
    return pricingByProduct;
  }

  private static async readAddOnsByProduct(
    clientSlug: string
  ): Promise<Map<number, MenuProductAddOnDto[]>> {
    const rows = await db
      .select({
        productId: productAddons.productId,
        id: menuAddons.id,
        name: {
          en: menuAddons.nameEn,
          ar: menuAddons.nameAr,
        },
        price: menuAddons.price,
        isBaristaWay: productAddons.isBaristaWay,
      })
      .from(productAddons)
      .innerJoin(menuProducts, eq(productAddons.productId, menuProducts.id))
      .innerJoin(menuAddons, eq(productAddons.addonId, menuAddons.id))
      .where(
        and(
          eq(menuProducts.clientSlug, clientSlug),
          eq(menuAddons.clientSlug, clientSlug)
        )
      )
      .orderBy(asc(productAddons.sortOrder), asc(menuAddons.id));

    const addOnsByProduct = new Map<number, MenuProductAddOnDto[]>();
    for (const { productId, ...addon } of rows) {
      pushTo(addOnsByProduct, productId, addon);
    }
    return addOnsByProduct;
  }

  private static async readRelatedByProduct(
    clientSlug: string
  ): Promise<Map<number, number[]>> {
    const relatedProducts = alias(menuProducts, "related_products");

    const rows = await db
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
          eq(menuProducts.clientSlug, clientSlug),
          eq(relatedProducts.clientSlug, clientSlug)
        )
      )
      .orderBy(
        asc(productRelated.sortOrder),
        asc(productRelated.relatedProductId)
      );

    const relatedByProduct = new Map<number, number[]>();
    for (const row of rows) {
      pushTo(relatedByProduct, row.productId, row.relatedProductId);
    }
    return relatedByProduct;
  }
}

export class MenuService {
  static async getMenu(clientSlug: string): Promise<Result<MenuDto>> {
    const configResult = await MenuReader.readVerifiedConfig(clientSlug);
    if (!configResult.isSuccess) {
      return configResult;
    }

    const [catalog, rawPairings, rawSignatures] = await Promise.all([
      MenuReader.readCatalog(clientSlug),
      MenuReader.readPairings(clientSlug),
      MenuReader.readSignatures(clientSlug),
    ]);

    const hasProduct = (id: number): boolean =>
      Object.hasOwn(catalog.products, id);

    const pairings: MenuPairingDto[] = rawPairings.map((pairing) => ({
      ...pairing,
      items: pairing.items.filter(hasProduct),
    }));
    const signatures = rawSignatures.filter(hasProduct);

    const { updatedAt, currency, popup } = configResult.value;

    return ok({
      updatedAt,
      currency,
      products: catalog.products,
      categories: catalog.categories,
      signatures,
      pairings,
      popup,
    });
  }
}
