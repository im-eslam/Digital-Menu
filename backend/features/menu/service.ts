import { asc, eq, inArray } from "drizzle-orm";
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
  MenuAddOnDto,
  MenuCategoryDto,
  MenuDto,
  MenuPairingDto,
  MenuPriceOptionDto,
  MenuProductDto,
  MenuProductSummaryDto,
} from "./dtos/menu-read-dto.ts";
import { MenuErrors } from "./errors.ts";

type ProductRow = typeof menuProducts.$inferSelect;
type PriceOptionRow = typeof priceOptions.$inferSelect;
type AddonRow = typeof menuAddons.$inferSelect;

export class MenuService {
  static async getMenu(clientSlug: string): Promise<Result<MenuDto>> {
    const [client] = await db
      .select({ isActive: clients.isActive })
      .from(clients)
      .where(eq(clients.slug, clientSlug))
      .limit(1);

    if (!client) {
      return fail(MenuErrors.ClientNotFound);
    }
    if (!client.isActive) {
      return fail(MenuErrors.ClientInactive);
    }

    const [config, categories, products] = await Promise.all([
      MenuRepository.findConfig(clientSlug),
      MenuRepository.findCategories(clientSlug),
      MenuRepository.findProducts(clientSlug),
    ]);

    const productIds = products.map((p) => p.id);

    const [priceOptionRows, addonLinks, relatedLinks, signatureIds, pairings] =
      await Promise.all([
        MenuRepository.findPriceOptions(productIds),
        MenuRepository.findProductAddons(productIds),
        MenuRepository.findProductRelated(productIds),
        MenuRepository.findSignatureProductIds(clientSlug),
        MenuRepository.findPairings(clientSlug),
      ]);

    const builder = new MenuAssembler(
      products,
      priceOptionRows,
      addonLinks,
      relatedLinks
    );

    return ok({
      updatedAt: MenuAssembler.latestTimestamp(config, products).toISOString(),
      currency: config.currency,
      badges: builder.distinctBadges(),
      categories: builder.buildCategories(categories),
      signatures: builder.buildSummaries(signatureIds),
      pairings: await MenuAssembler.buildPairings(pairings, builder),
      popup: {
        enabled: config.popupEnabled,
        image: config.popupImage,
        delaySeconds: config.popupDelaySeconds,
      },
    });
  }
}

class MenuRepository {
  static async findConfig(clientSlug: string) {
    const [row] = await db
      .select()
      .from(menuConfig)
      .where(eq(menuConfig.clientSlug, clientSlug))
      .limit(1);
    // A client without menu_config yet (not set up) still needs a safe default
    // rather than a crash — an empty, disabled menu is a valid state.
    return (
      row ?? {
        clientSlug,
        currency: "",
        popupEnabled: false,
        popupImage: null,
        popupDelaySeconds: 1,
        updatedAt: new Date(0),
      }
    );
  }

  static findCategories(clientSlug: string) {
    return db
      .select()
      .from(menuCategories)
      .where(eq(menuCategories.clientSlug, clientSlug))
      .orderBy(asc(menuCategories.sortOrder));
  }

  static findProducts(clientSlug: string) {
    return db
      .select()
      .from(menuProducts)
      .where(eq(menuProducts.clientSlug, clientSlug))
      .orderBy(asc(menuProducts.sortOrder));
  }

  static findPriceOptions(productIds: number[]) {
    if (productIds.length === 0) return Promise.resolve([]);
    return db
      .select()
      .from(priceOptions)
      .where(inArray(priceOptions.productId, productIds))
      .orderBy(asc(priceOptions.sortOrder));
  }

  static findProductAddons(productIds: number[]) {
    if (productIds.length === 0) return Promise.resolve([]);
    return db
      .select({
        productId: productAddons.productId,
        sortOrder: productAddons.sortOrder,
        addon: menuAddons,
      })
      .from(productAddons)
      .innerJoin(menuAddons, eq(productAddons.addonId, menuAddons.id))
      .where(inArray(productAddons.productId, productIds))
      .orderBy(asc(productAddons.sortOrder));
  }

  static findProductRelated(productIds: number[]) {
    if (productIds.length === 0) return Promise.resolve([]);
    return db
      .select({
        productId: productRelated.productId,
        sortOrder: productRelated.sortOrder,
        related: menuProducts,
      })
      .from(productRelated)
      .innerJoin(
        menuProducts,
        eq(productRelated.relatedProductId, menuProducts.id)
      )
      .where(inArray(productRelated.productId, productIds))
      .orderBy(asc(productRelated.sortOrder));
  }

  static async findSignatureProductIds(clientSlug: string): Promise<number[]> {
    const rows = await db
      .select({ productId: menuSignatures.productId })
      .from(menuSignatures)
      .where(eq(menuSignatures.clientSlug, clientSlug))
      .orderBy(asc(menuSignatures.sortOrder));
    return rows.map((r) => r.productId);
  }

  static findPairings(clientSlug: string) {
    return db
      .select()
      .from(menuPairings)
      .where(eq(menuPairings.clientSlug, clientSlug))
      .orderBy(asc(menuPairings.sortOrder));
  }

  static findPairingItems(pairingIds: number[]) {
    if (pairingIds.length === 0) return Promise.resolve([]);
    return db
      .select({
        pairingId: pairingItems.pairingId,
        sortOrder: pairingItems.sortOrder,
        product: menuProducts,
      })
      .from(pairingItems)
      .innerJoin(menuProducts, eq(pairingItems.productId, menuProducts.id))
      .where(inArray(pairingItems.pairingId, pairingIds))
      .orderBy(asc(pairingItems.sortOrder));
  }
}

/** Turns the flat rows above into the nested, ready-to-display DTO shape. */
class MenuAssembler {
  private readonly productsById = new Map<number, ProductRow>();
  private readonly priceOptionsByProduct = new Map<number, PriceOptionRow[]>();
  private readonly addonsByProduct = new Map<number, AddonRow[]>();
  private readonly relatedByProduct = new Map<number, ProductRow[]>();

  constructor(
    products: ProductRow[],
    priceOptionRows: PriceOptionRow[],
    addonLinks: { productId: number; addon: AddonRow }[],
    relatedLinks: { productId: number; related: ProductRow }[]
  ) {
    for (const product of products) {
      this.productsById.set(product.id, product);
    }
    for (const row of priceOptionRows) {
      MenuAssembler.push(this.priceOptionsByProduct, row.productId, row);
    }
    for (const link of addonLinks) {
      MenuAssembler.push(this.addonsByProduct, link.productId, link.addon);
    }
    for (const link of relatedLinks) {
      MenuAssembler.push(this.relatedByProduct, link.productId, link.related);
    }
  }

  buildCategories(
    categories: (typeof menuCategories.$inferSelect)[]
  ): MenuCategoryDto[] {
    const productsByCategory = new Map<number, ProductRow[]>();
    for (const product of this.productsById.values()) {
      MenuAssembler.push(productsByCategory, product.categoryId, product);
    }

    return categories.map((category) => ({
      id: category.id,
      name: { en: category.nameEn, ar: category.nameAr },
      products: (productsByCategory.get(category.id) ?? []).map((p) =>
        this.toProduct(p)
      ),
    }));
  }

  buildSummaries(productIds: number[]): MenuProductSummaryDto[] {
    return productIds
      .map((id) => this.productsById.get(id))
      .filter((p): p is ProductRow => p !== undefined)
      .map((p) => this.toSummary(p));
  }

  distinctBadges(): string[] {
    const badges = new Set<string>();
    for (const product of this.productsById.values()) {
      if (product.badge) badges.add(product.badge);
    }
    return [...badges];
  }

  static async buildPairings(
    pairings: (typeof menuPairings.$inferSelect)[],
    builder: MenuAssembler
  ): Promise<MenuPairingDto[]> {
    if (pairings.length === 0) return [];

    const items = await MenuRepository.findPairingItems(
      pairings.map((p) => p.id)
    );
    const itemsByPairing = new Map<number, ProductRow[]>();
    for (const item of items) {
      MenuAssembler.push(itemsByPairing, item.pairingId, item.product);
    }

    return pairings.map((pairing) => ({
      id: pairing.id,
      items: (itemsByPairing.get(pairing.id) ?? []).map((p) =>
        builder.toSummary(p)
      ),
      pricing: {
        price: pairing.price,
        discount: pairing.discount,
        final: pairing.final,
      },
    }));
  }

  static latestTimestamp(
    config: { updatedAt: Date },
    products: ProductRow[]
  ): Date {
    let latest = config.updatedAt;
    // menuProducts has no updatedAt column in the current schema — this
    // uses config.updatedAt alone for now. Revisit once products/categories
    // track their own updatedAt, so an edit elsewhere actually bumps this.
    return latest;
  }

  private toSummary(product: ProductRow): MenuProductSummaryDto {
    return {
      id: product.id,
      name: { en: product.nameEn, ar: product.nameAr },
      image: product.image,
      availability: product.availability,
      badge: product.badge,
      pricingType: product.pricingType,
      pricing: this.toPriceOptions(product.id),
    };
  }

  private toProduct(product: ProductRow): MenuProductDto {
    return {
      ...this.toSummary(product),
      description: { en: product.descriptionEn, ar: product.descriptionAr },
      addOns: (this.addonsByProduct.get(product.id) ?? []).map(
        (addon): MenuAddOnDto => ({
          id: addon.id,
          name: { en: addon.nameEn, ar: addon.nameAr },
          pricing: { price: addon.price, discount: 0, final: addon.price },
        })
      ),
      oftenOrderedWith: (this.relatedByProduct.get(product.id) ?? []).map(
        (related) => this.toSummary(related)
      ),
    };
  }

  private toPriceOptions(productId: number): MenuPriceOptionDto[] {
    return (this.priceOptionsByProduct.get(productId) ?? []).map((opt) => ({
      id: opt.id,
      name:
        opt.nameEn !== null && opt.nameAr !== null
          ? { en: opt.nameEn, ar: opt.nameAr }
          : null,
      pricing: { price: opt.price, discount: opt.discount, final: opt.final },
    }));
  }

  private static push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
    const list = map.get(key);
    if (list) {
      list.push(value);
    } else {
      map.set(key, [value]);
    }
  }
}
