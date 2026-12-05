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

export class MenuService {
  static async getMenu(clientSlug: string): Promise<Result<MenuDto>> {
    const configResult = await MenuService.findVerifiedConfig(clientSlug);
    if (!configResult.isSuccess) {
      return configResult;
    }

    const [catalog, pairings, signatures] = await Promise.all([
      MenuService.buildCatalog(clientSlug),
      MenuService.buildPairings(clientSlug),
      MenuService.buildSignatures(clientSlug),
    ]);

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

  private static async findVerifiedConfig(clientSlug: string): Promise<
    Result<{
      updatedAt: string;
      currency: string;
      popup: MenuPopupDto;
    }>
  > {
    if (!clientSlug || clientSlug.includes("\0")) {
      return fail(MenuErrors.ClientNotFound, "invalid client slug");
    }

    const [[client], [config]] = await Promise.all([
      db
        .select({ isActive: clients.isActive })
        .from(clients)
        .where(eq(clients.slug, clientSlug))
        .limit(1),
      db
        .select({
          updatedAt: menuConfig.updatedAt,
          currency: menuConfig.currency,
          popup: {
            enabled: menuConfig.popupEnabled,
            image: menuConfig.popupImage,
            delaySeconds: menuConfig.popupDelaySeconds,
          },
        })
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

    return ok({
      updatedAt: config.updatedAt.toISOString(),
      currency: config.currency,
      popup: config.popup,
    });
  }

  private static async buildCatalog(clientSlug: string): Promise<{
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
      MenuService.fetchPricingByProduct(clientSlug),
      MenuService.fetchAddOnsByProduct(clientSlug),
      MenuService.fetchRelatedByProduct(clientSlug),
    ]);

    const productIdsByCategory = new Map<number, number[]>();
    const products: Record<number, MenuProductDto> = {};
    for (const { categoryId, ...product } of productRows) {
      products[product.id] = {
        ...product,
        pricing: pricingByProduct.get(product.id) ?? [],
        addOns: addOnsByProduct.get(product.id) ?? [],
        oftenOrderedWith: relatedByProduct.get(product.id) ?? [],
      };
      pushTo(productIdsByCategory, categoryId, product.id);
    }

    const categories: MenuCategoryDto[] = categoryRows.map((row) => ({
      ...row,
      products: productIdsByCategory.get(row.id) ?? [],
    }));

    return { products, categories };
  }

  private static async fetchPricingByProduct(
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

  private static async fetchAddOnsByProduct(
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

  private static async fetchRelatedByProduct(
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

  private static async buildPairings(
    clientSlug: string
  ): Promise<MenuPairingDto[]> {
    const [pairingRows, itemRows] = await Promise.all([
      db
        .select({
          id: menuPairings.id,
          pricing: {
            price: menuPairings.price,
            discount: menuPairings.discount,
            final: menuPairings.final,
          },
        })
        .from(menuPairings)
        .where(eq(menuPairings.clientSlug, clientSlug))
        .orderBy(asc(menuPairings.sortOrder), asc(menuPairings.id)),
      db
        .select({
          pairingId: pairingItems.pairingId,
          productId: pairingItems.productId,
        })
        .from(pairingItems)
        .innerJoin(menuPairings, eq(pairingItems.pairingId, menuPairings.id))
        .innerJoin(menuProducts, eq(pairingItems.productId, menuProducts.id))
        .where(
          and(
            eq(menuPairings.clientSlug, clientSlug),
            eq(menuProducts.clientSlug, clientSlug)
          )
        )
        .orderBy(asc(pairingItems.sortOrder), asc(pairingItems.productId)),
    ]);

    const itemIdsByPairing = new Map<number, number[]>();
    for (const row of itemRows) {
      pushTo(itemIdsByPairing, row.pairingId, row.productId);
    }

    return pairingRows.map((row) => ({
      id: row.id,
      items: itemIdsByPairing.get(row.id) ?? [],
      pricing: row.pricing,
    }));
  }

  private static async buildSignatures(clientSlug: string): Promise<number[]> {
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
}
