import { and, asc, eq, inArray } from "drizzle-orm";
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
  MenuPopupDto,
  MenuPriceOptionDto,
  MenuProductAddOnDto,
  MenuProductDto,
  MenuProductSummaryDto,
  PricingType,
} from "./dtos/menu-read-dto.ts";
import { MenuErrors } from "./errors.ts";

type ConfigRow = typeof menuConfig.$inferSelect;
type CategoryRow = typeof menuCategories.$inferSelect;
type ProductRow = typeof menuProducts.$inferSelect;
type PriceOptionRow = typeof priceOptions.$inferSelect;
type PairingRow = typeof menuPairings.$inferSelect;

interface ProductAddonRow {
  readonly productId: number;
  readonly id: number;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly price: number;
  readonly isBaristaWay: boolean;
}

interface ProductRelatedRow {
  readonly productId: number;
  readonly relatedProductId: number;
}

interface PairingItemRow {
  readonly pairingId: number;
  readonly productId: number;
}

class MenuRepository {
  static async findClient(
    clientSlug: string
  ): Promise<{ isActive: boolean } | null> {
    const [row] = await db
      .select({ isActive: clients.isActive })
      .from(clients)
      .where(eq(clients.slug, clientSlug))
      .limit(1);

    return row ?? null;
  }

  static async findConfig(clientSlug: string): Promise<ConfigRow | null> {
    const [row] = await db
      .select()
      .from(menuConfig)
      .where(eq(menuConfig.clientSlug, clientSlug))
      .limit(1);

    return row ?? null;
  }

  static findCategories(clientSlug: string): Promise<CategoryRow[]> {
    return db
      .select()
      .from(menuCategories)
      .where(eq(menuCategories.clientSlug, clientSlug))
      .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.id));
  }

  static findProducts(clientSlug: string): Promise<ProductRow[]> {
    return db
      .select()
      .from(menuProducts)
      .where(eq(menuProducts.clientSlug, clientSlug))
      .orderBy(asc(menuProducts.sortOrder), asc(menuProducts.id));
  }

  static findPriceOptions(productIds: number[]): Promise<PriceOptionRow[]> {
    if (productIds.length === 0) {
      return Promise.resolve([]);
    }

    return db
      .select()
      .from(priceOptions)
      .where(inArray(priceOptions.productId, productIds))
      .orderBy(asc(priceOptions.sortOrder), asc(priceOptions.id));
  }

  static findProductAddons(
    clientSlug: string,
    productIds: number[]
  ): Promise<ProductAddonRow[]> {
    if (productIds.length === 0) {
      return Promise.resolve([]);
    }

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
      .innerJoin(menuAddons, eq(productAddons.addonId, menuAddons.id))
      .where(
        and(
          inArray(productAddons.productId, productIds),
          eq(menuAddons.clientSlug, clientSlug)
        )
      )
      .orderBy(asc(productAddons.sortOrder), asc(menuAddons.id));
  }

  static findProductRelated(
    productIds: number[]
  ): Promise<ProductRelatedRow[]> {
    if (productIds.length === 0) {
      return Promise.resolve([]);
    }

    return db
      .select({
        productId: productRelated.productId,
        relatedProductId: productRelated.relatedProductId,
      })
      .from(productRelated)
      .where(inArray(productRelated.productId, productIds))
      .orderBy(
        asc(productRelated.sortOrder),
        asc(productRelated.relatedProductId)
      );
  }

  static async findSignatureProductIds(clientSlug: string): Promise<number[]> {
    const rows = await db
      .select({ productId: menuSignatures.productId })
      .from(menuSignatures)
      .where(eq(menuSignatures.clientSlug, clientSlug))
      .orderBy(asc(menuSignatures.sortOrder), asc(menuSignatures.productId));

    return rows.map((row) => row.productId);
  }

  static findPairings(clientSlug: string): Promise<PairingRow[]> {
    return db
      .select()
      .from(menuPairings)
      .where(eq(menuPairings.clientSlug, clientSlug))
      .orderBy(asc(menuPairings.sortOrder), asc(menuPairings.id));
  }

  static findPairingItems(pairingIds: number[]): Promise<PairingItemRow[]> {
    if (pairingIds.length === 0) {
      return Promise.resolve([]);
    }

    return db
      .select({
        pairingId: pairingItems.pairingId,
        productId: pairingItems.productId,
      })
      .from(pairingItems)
      .where(inArray(pairingItems.pairingId, pairingIds))
      .orderBy(asc(pairingItems.sortOrder), asc(pairingItems.productId));
  }
}

class MenuAssembler {
  private readonly products: readonly ProductRow[];
  private readonly summariesById = new Map<number, MenuProductSummaryDto>();
  private readonly addonsByProduct = new Map<number, MenuProductAddOnDto[]>();
  private readonly relatedIdsByProduct = new Map<number, number[]>();

  constructor(
    products: readonly ProductRow[],
    priceOptionRows: readonly PriceOptionRow[],
    addonRows: readonly ProductAddonRow[],
    relatedRows: readonly ProductRelatedRow[]
  ) {
    this.products = products;

    const priceOptionsByProduct = new Map<number, MenuPriceOptionDto[]>();
    for (const row of priceOptionRows) {
      MenuAssembler.push(
        priceOptionsByProduct,
        row.productId,
        MenuAssembler.toPriceOption(row)
      );
    }

    for (const product of products) {
      this.summariesById.set(
        product.id,
        MenuAssembler.toSummary(
          product,
          priceOptionsByProduct.get(product.id) ?? []
        )
      );
    }

    for (const row of addonRows) {
      MenuAssembler.push(
        this.addonsByProduct,
        row.productId,
        MenuAssembler.toProductAddOn(row)
      );
    }

    for (const row of relatedRows) {
      MenuAssembler.push(
        this.relatedIdsByProduct,
        row.productId,
        row.relatedProductId
      );
    }
  }

  buildCategories(categories: readonly CategoryRow[]): MenuCategoryDto[] {
    const productsByCategory = new Map<number, ProductRow[]>();
    for (const product of this.products) {
      MenuAssembler.push(productsByCategory, product.categoryId, product);
    }

    return categories.map((category) => ({
      id: category.id,
      name: { en: category.nameEn, ar: category.nameAr },
      products: (productsByCategory.get(category.id) ?? []).map((product) =>
        this.toProduct(product)
      ),
    }));
  }

  buildSummaries(productIds: readonly number[]): MenuProductSummaryDto[] {
    const summaries: MenuProductSummaryDto[] = [];
    for (const id of productIds) {
      const summary = this.summariesById.get(id);
      if (summary) {
        summaries.push(summary);
      }
    }
    return summaries;
  }

  buildPairings(
    pairings: readonly PairingRow[],
    pairingItemRows: readonly PairingItemRow[]
  ): MenuPairingDto[] {
    const itemIdsByPairing = new Map<number, number[]>();
    for (const row of pairingItemRows) {
      MenuAssembler.push(itemIdsByPairing, row.pairingId, row.productId);
    }

    return pairings.map((pairing) => ({
      id: pairing.id,
      items: this.buildSummaries(itemIdsByPairing.get(pairing.id) ?? []),
      pricing: {
        price: pairing.price,
        discount: pairing.discount,
        final: pairing.final ?? pairing.price - pairing.discount,
      },
    }));
  }

  static buildPopup(config: ConfigRow): MenuPopupDto {
    return {
      enabled: config.popupEnabled,
      image: config.popupImage,
      delaySeconds: config.popupDelaySeconds,
    };
  }

  private toProduct(product: ProductRow): MenuProductDto {
    const summary =
      this.summariesById.get(product.id) ??
      MenuAssembler.toSummary(product, []);

    return {
      ...summary,
      description: { en: product.descriptionEn, ar: product.descriptionAr },
      addOns: this.addonsByProduct.get(product.id) ?? [],
      oftenOrderedWith: this.buildSummaries(
        this.relatedIdsByProduct.get(product.id) ?? []
      ),
    };
  }

  private static toSummary(
    product: ProductRow,
    pricing: readonly MenuPriceOptionDto[]
  ): MenuProductSummaryDto {
    return {
      id: product.id,
      name: { en: product.nameEn, ar: product.nameAr },
      image: product.image,
      availability: MenuAssembler.toAvailability(product.availability),
      badge: MenuAssembler.toBadge(product.badge),
      pricingType: MenuAssembler.toPricingType(product.pricingType),
      pricing,
    };
  }

  private static toPriceOption(row: PriceOptionRow): MenuPriceOptionDto {
    return {
      id: row.id,
      name:
        row.nameEn === null && row.nameAr === null
          ? null
          : { en: row.nameEn, ar: row.nameAr },
      pricing: {
        price: row.price,
        discount: row.discount,
        final: row.final ?? row.price - row.discount,
      },
    };
  }

  private static toProductAddOn(row: ProductAddonRow): MenuProductAddOnDto {
    return {
      id: row.id,
      name: { en: row.nameEn, ar: row.nameAr },
      price: row.price,
      isBaristaWay: row.isBaristaWay,
    };
  }

  private static toAvailability(value: string): Availability {
    return value === "out_of_stock" ? "out_of_stock" : "in_stock";
  }

  private static toPricingType(value: string): PricingType {
    return value === "multiple" ? "multiple" : "single";
  }

  private static toBadge(value: string | null): Badge | null {
    if (value === "new" || value === "top") {
      return value;
    }
    return null;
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

export class MenuService {
  static async getMenu(clientSlug: string): Promise<Result<MenuDto>> {
    const [client, config] = await Promise.all([
      MenuRepository.findClient(clientSlug),
      MenuRepository.findConfig(clientSlug),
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

    const [categories, products, signatureProductIds, pairings] =
      await Promise.all([
        MenuRepository.findCategories(clientSlug),
        MenuRepository.findProducts(clientSlug),
        MenuRepository.findSignatureProductIds(clientSlug),
        MenuRepository.findPairings(clientSlug),
      ]);

    const productIds = products.map((product) => product.id);
    const pairingIds = pairings.map((pairing) => pairing.id);

    const [priceOptionRows, addonRows, relatedRows, pairingItemRows] =
      await Promise.all([
        MenuRepository.findPriceOptions(productIds),
        MenuRepository.findProductAddons(clientSlug, productIds),
        MenuRepository.findProductRelated(productIds),
        MenuRepository.findPairingItems(pairingIds),
      ]);

    const assembler = new MenuAssembler(
      products,
      priceOptionRows,
      addonRows,
      relatedRows
    );

    return ok({
      updatedAt: config.updatedAt.toISOString(),
      currency: config.currency,
      categories: assembler.buildCategories(categories),
      signatures: assembler.buildSummaries(signatureProductIds),
      pairings: assembler.buildPairings(pairings, pairingItemRows),
      popup: MenuAssembler.buildPopup(config),
    });
  }
}
