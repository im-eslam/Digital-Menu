import {
  and,
  asc,
  count,
  eq,
  getTableColumns,
  inArray,
  sql,
  type AnyColumn,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../../../lib/db.ts";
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
} from "../../../schema/_index.ts";

export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DbExecutor = typeof db | DbTransaction;

export type ClientRow = typeof clients.$inferSelect;
export type ConfigRow = typeof menuConfig.$inferSelect;
export type CategoryRow = typeof menuCategories.$inferSelect;
export type ProductRow = typeof menuProducts.$inferSelect;
export type PriceOptionRow = typeof priceOptions.$inferSelect;
export type AddonRow = typeof menuAddons.$inferSelect;
export type ProductAddonRow = typeof productAddons.$inferSelect;
export type ProductRelatedRow = typeof productRelated.$inferSelect;
export type SignatureRow = typeof menuSignatures.$inferSelect;
export type PairingRow = typeof menuPairings.$inferSelect;
export type PairingItemRow = typeof pairingItems.$inferSelect;

function buildSortOrderCase(column: AnyColumn, orderedIds: readonly number[]) {
  const branches = sql.join(
    orderedIds.map(
      (id, index) => sql`WHEN ${id}::integer THEN ${index}::integer`
    ),
    sql` `
  );
  return sql`CASE ${column} ${branches} END`;
}

export class MenuRepository {
  static async findClient(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<ClientRow | null> {
    const [row] = await executor
      .select()
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);
    return row ?? null;
  }

  static async configExists(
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

  static async findConfig(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<ConfigRow | null> {
    const [row] = await executor
      .select()
      .from(menuConfig)
      .where(eq(menuConfig.clientId, clientId))
      .limit(1);
    return row ?? null;
  }

  static async updateConfig(
    clientId: string,
    patch: Partial<
      Pick<
        ConfigRow,
        "currency" | "popupEnabled" | "popupImage" | "popupDelaySeconds"
      >
    >,
    executor: DbExecutor = db
  ): Promise<ConfigRow | null> {
    const [row] = await executor
      .update(menuConfig)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(menuConfig.clientId, clientId))
      .returning();
    return row ?? null;
  }

  static async touchConfig(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const [row] = await executor
      .update(menuConfig)
      .set({ updatedAt: new Date() })
      .where(eq(menuConfig.clientId, clientId))
      .returning({ clientId: menuConfig.clientId });
    return row !== undefined;
  }

  static async listCategories(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<CategoryRow[]> {
    return executor
      .select()
      .from(menuCategories)
      .where(eq(menuCategories.clientId, clientId))
      .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.id));
  }

  static async findCategory(
    clientId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<CategoryRow | null> {
    const [row] = await executor
      .select()
      .from(menuCategories)
      .where(
        and(eq(menuCategories.clientId, clientId), eq(menuCategories.id, id))
      )
      .limit(1);
    return row ?? null;
  }

  static async listCategoryIds(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ id: menuCategories.id })
      .from(menuCategories)
      .where(eq(menuCategories.clientId, clientId));
    return rows.map((row) => row.id);
  }

  static async nextCategorySortOrder(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ next }] = await executor
      .select({
        next: sql<number>`COALESCE(MAX(${menuCategories.sortOrder}), -1) + 1`.mapWith(
          Number
        ),
      })
      .from(menuCategories)
      .where(eq(menuCategories.clientId, clientId));
    return next;
  }

  static async insertCategory(
    values: typeof menuCategories.$inferInsert,
    executor: DbExecutor = db
  ): Promise<CategoryRow> {
    const [row] = await executor
      .insert(menuCategories)
      .values(values)
      .returning();
    return row;
  }

  static async updateCategory(
    clientId: string,
    id: number,
    patch: Partial<Pick<CategoryRow, "nameEn" | "nameAr">>,
    executor: DbExecutor = db
  ): Promise<CategoryRow | null> {
    const [row] = await executor
      .update(menuCategories)
      .set(patch)
      .where(
        and(eq(menuCategories.clientId, clientId), eq(menuCategories.id, id))
      )
      .returning();
    return row ?? null;
  }

  static async countProductsInCategory(
    clientId: string,
    categoryId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ total }] = await executor
      .select({ total: count() })
      .from(menuProducts)
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          eq(menuProducts.categoryId, categoryId)
        )
      );
    return total;
  }

  static async deleteCategory(
    clientId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const deleted = await executor
      .delete(menuCategories)
      .where(
        and(eq(menuCategories.clientId, clientId), eq(menuCategories.id, id))
      )
      .returning({ id: menuCategories.id });
    return deleted.length;
  }

  static async reorderCategories(
    clientId: string,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (ids.length === 0) return;
    await executor
      .update(menuCategories)
      .set({ sortOrder: buildSortOrderCase(menuCategories.id, ids) })
      .where(
        and(
          eq(menuCategories.clientId, clientId),
          inArray(menuCategories.id, [...ids])
        )
      );
  }

  static async listProducts(
    clientId: string,
    categoryId?: number,
    executor: DbExecutor = db
  ): Promise<ProductRow[]> {
    return executor
      .select()
      .from(menuProducts)
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          categoryId !== undefined
            ? eq(menuProducts.categoryId, categoryId)
            : undefined
        )
      )
      .orderBy(asc(menuProducts.sortOrder), asc(menuProducts.id));
  }

  static async findProduct(
    clientId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<ProductRow | null> {
    const [row] = await executor
      .select()
      .from(menuProducts)
      .where(and(eq(menuProducts.clientId, clientId), eq(menuProducts.id, id)))
      .limit(1);
    return row ?? null;
  }

  static async countClientProductsByIds(
    clientId: string,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const [{ total }] = await executor
      .select({ total: count() })
      .from(menuProducts)
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          inArray(menuProducts.id, [...ids])
        )
      );
    return total;
  }

  static async listProductIdsInCategory(
    clientId: string,
    categoryId: number,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ id: menuProducts.id })
      .from(menuProducts)
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          eq(menuProducts.categoryId, categoryId)
        )
      );
    return rows.map((row) => row.id);
  }

  static async nextProductSortOrder(
    clientId: string,
    categoryId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ next }] = await executor
      .select({
        next: sql<number>`COALESCE(MAX(${menuProducts.sortOrder}), -1) + 1`.mapWith(
          Number
        ),
      })
      .from(menuProducts)
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          eq(menuProducts.categoryId, categoryId)
        )
      );
    return next;
  }

  static async insertProduct(
    values: typeof menuProducts.$inferInsert,
    executor: DbExecutor = db
  ): Promise<ProductRow> {
    const [row] = await executor
      .insert(menuProducts)
      .values(values)
      .returning();
    return row;
  }

  static async updateProduct(
    clientId: string,
    id: number,
    patch: Partial<
      Pick<
        ProductRow,
        | "categoryId"
        | "nameEn"
        | "nameAr"
        | "descriptionEn"
        | "descriptionAr"
        | "image"
        | "availability"
        | "badge"
        | "isSinglePrice"
        | "sortOrder"
      >
    >,
    executor: DbExecutor = db
  ): Promise<ProductRow | null> {
    const [row] = await executor
      .update(menuProducts)
      .set(patch)
      .where(and(eq(menuProducts.clientId, clientId), eq(menuProducts.id, id)))
      .returning();
    return row ?? null;
  }

  static async countProductPairings(
    clientId: string,
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ total }] = await executor
      .select({ total: count() })
      .from(pairingItems)
      .innerJoin(menuPairings, eq(pairingItems.pairingId, menuPairings.id))
      .where(
        and(
          eq(menuPairings.clientId, clientId),
          eq(pairingItems.productId, productId)
        )
      );
    return total;
  }

  static async countProductUsedAsRelated(
    clientId: string,
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ total }] = await executor
      .select({ total: count() })
      .from(productRelated)
      .innerJoin(menuProducts, eq(productRelated.productId, menuProducts.id))
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          eq(productRelated.relatedProductId, productId)
        )
      );
    return total;
  }

  static async isProductSignature(
    clientId: string,
    productId: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const [row] = await executor
      .select({ productId: menuSignatures.productId })
      .from(menuSignatures)
      .where(
        and(
          eq(menuSignatures.clientId, clientId),
          eq(menuSignatures.productId, productId)
        )
      )
      .limit(1);
    return row !== undefined;
  }

  static async deleteProduct(
    clientId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const deleted = await executor
      .delete(menuProducts)
      .where(and(eq(menuProducts.clientId, clientId), eq(menuProducts.id, id)))
      .returning({ id: menuProducts.id });
    return deleted.length;
  }

  static async reorderProductsInCategory(
    clientId: string,
    categoryId: number,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (ids.length === 0) return;
    await executor
      .update(menuProducts)
      .set({ sortOrder: buildSortOrderCase(menuProducts.id, ids) })
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          eq(menuProducts.categoryId, categoryId),
          inArray(menuProducts.id, [...ids])
        )
      );
  }

  static async listPriceOptionsForProducts(
    clientId: string,
    categoryId?: number,
    executor: DbExecutor = db
  ): Promise<PriceOptionRow[]> {
    return executor
      .select(getTableColumns(priceOptions))
      .from(priceOptions)
      .innerJoin(menuProducts, eq(priceOptions.productId, menuProducts.id))
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          categoryId !== undefined
            ? eq(menuProducts.categoryId, categoryId)
            : undefined
        )
      )
      .orderBy(asc(priceOptions.sortOrder), asc(priceOptions.id));
  }

  static async listPriceOptionsByProduct(
    productId: number,
    executor: DbExecutor = db
  ): Promise<PriceOptionRow[]> {
    return executor
      .select()
      .from(priceOptions)
      .where(eq(priceOptions.productId, productId))
      .orderBy(asc(priceOptions.sortOrder), asc(priceOptions.id));
  }

  static async findPriceOption(
    productId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<PriceOptionRow | null> {
    const [row] = await executor
      .select()
      .from(priceOptions)
      .where(
        and(eq(priceOptions.productId, productId), eq(priceOptions.id, id))
      )
      .limit(1);
    return row ?? null;
  }

  static async listPriceOptionIds(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ id: priceOptions.id })
      .from(priceOptions)
      .where(eq(priceOptions.productId, productId));
    return rows.map((row) => row.id);
  }

  static async nextPriceOptionSortOrder(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ next }] = await executor
      .select({
        next: sql<number>`COALESCE(MAX(${priceOptions.sortOrder}), -1) + 1`.mapWith(
          Number
        ),
      })
      .from(priceOptions)
      .where(eq(priceOptions.productId, productId));
    return next;
  }

  static async insertPriceOption(
    values: typeof priceOptions.$inferInsert,
    executor: DbExecutor = db
  ): Promise<PriceOptionRow> {
    const [row] = await executor
      .insert(priceOptions)
      .values(values)
      .returning();
    return row;
  }

  static async updatePriceOption(
    productId: number,
    id: number,
    patch: Partial<
      Pick<PriceOptionRow, "nameEn" | "nameAr" | "price" | "discount">
    >,
    executor: DbExecutor = db
  ): Promise<PriceOptionRow | null> {
    const [row] = await executor
      .update(priceOptions)
      .set(patch)
      .where(
        and(eq(priceOptions.productId, productId), eq(priceOptions.id, id))
      )
      .returning();
    return row ?? null;
  }

  static async deletePriceOption(
    productId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const deleted = await executor
      .delete(priceOptions)
      .where(
        and(eq(priceOptions.productId, productId), eq(priceOptions.id, id))
      )
      .returning({ id: priceOptions.id });
    return deleted.length;
  }

  static async reorderPriceOptions(
    productId: number,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (ids.length === 0) return;
    await executor
      .update(priceOptions)
      .set({ sortOrder: buildSortOrderCase(priceOptions.id, ids) })
      .where(
        and(
          eq(priceOptions.productId, productId),
          inArray(priceOptions.id, [...ids])
        )
      );
  }

  static async listAddons(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<AddonRow[]> {
    return executor
      .select()
      .from(menuAddons)
      .where(eq(menuAddons.clientId, clientId))
      .orderBy(asc(menuAddons.id));
  }

  static async listProductAddonsForClient(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<ProductAddonRow[]> {
    return executor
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

  static async findAddon(
    clientId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<AddonRow | null> {
    const [row] = await executor
      .select()
      .from(menuAddons)
      .where(and(eq(menuAddons.clientId, clientId), eq(menuAddons.id, id)))
      .limit(1);
    return row ?? null;
  }

  static async insertAddon(
    values: typeof menuAddons.$inferInsert,
    executor: DbExecutor = db
  ): Promise<AddonRow> {
    const [row] = await executor.insert(menuAddons).values(values).returning();
    return row;
  }

  static async updateAddon(
    clientId: string,
    id: number,
    patch: Partial<Pick<AddonRow, "nameEn" | "nameAr" | "price">>,
    executor: DbExecutor = db
  ): Promise<AddonRow | null> {
    const [row] = await executor
      .update(menuAddons)
      .set(patch)
      .where(and(eq(menuAddons.clientId, clientId), eq(menuAddons.id, id)))
      .returning();
    return row ?? null;
  }

  static async countProductsUsingAddon(
    clientId: string,
    addonId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ total }] = await executor
      .select({ total: count() })
      .from(productAddons)
      .innerJoin(menuProducts, eq(productAddons.productId, menuProducts.id))
      .where(
        and(
          eq(menuProducts.clientId, clientId),
          eq(productAddons.addonId, addonId)
        )
      );
    return total;
  }

  static async deleteAddon(
    clientId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const deleted = await executor
      .delete(menuAddons)
      .where(and(eq(menuAddons.clientId, clientId), eq(menuAddons.id, id)))
      .returning({ id: menuAddons.id });
    return deleted.length;
  }

  static async findProductAddon(
    productId: number,
    addonId: number,
    executor: DbExecutor = db
  ): Promise<ProductAddonRow | null> {
    const [row] = await executor
      .select()
      .from(productAddons)
      .where(
        and(
          eq(productAddons.productId, productId),
          eq(productAddons.addonId, addonId)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async listProductAddonIds(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ addonId: productAddons.addonId })
      .from(productAddons)
      .where(eq(productAddons.productId, productId));
    return rows.map((row) => row.addonId);
  }

  static async nextProductAddonSortOrder(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ next }] = await executor
      .select({
        next: sql<number>`COALESCE(MAX(${productAddons.sortOrder}), -1) + 1`.mapWith(
          Number
        ),
      })
      .from(productAddons)
      .where(eq(productAddons.productId, productId));
    return next;
  }

  static async insertProductAddon(
    values: typeof productAddons.$inferInsert,
    executor: DbExecutor = db
  ): Promise<ProductAddonRow> {
    const [row] = await executor
      .insert(productAddons)
      .values(values)
      .returning();
    return row;
  }

  static async deleteProductAddon(
    productId: number,
    addonId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const deleted = await executor
      .delete(productAddons)
      .where(
        and(
          eq(productAddons.productId, productId),
          eq(productAddons.addonId, addonId)
        )
      )
      .returning({ addonId: productAddons.addonId });
    return deleted.length;
  }

  static async reorderProductAddons(
    productId: number,
    addonIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (addonIds.length === 0) return;
    await executor
      .update(productAddons)
      .set({ sortOrder: buildSortOrderCase(productAddons.addonId, addonIds) })
      .where(
        and(
          eq(productAddons.productId, productId),
          inArray(productAddons.addonId, [...addonIds])
        )
      );
  }

  static async listProductRelatedForClient(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<ProductRelatedRow[]> {
    const relatedProducts = alias(menuProducts, "related_products");
    return executor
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

  static async findProductRelated(
    productId: number,
    relatedProductId: number,
    executor: DbExecutor = db
  ): Promise<ProductRelatedRow | null> {
    const [row] = await executor
      .select()
      .from(productRelated)
      .where(
        and(
          eq(productRelated.productId, productId),
          eq(productRelated.relatedProductId, relatedProductId)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async listRelatedProductIds(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ relatedProductId: productRelated.relatedProductId })
      .from(productRelated)
      .where(eq(productRelated.productId, productId));
    return rows.map((row) => row.relatedProductId);
  }

  static async nextProductRelatedSortOrder(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ next }] = await executor
      .select({
        next: sql<number>`COALESCE(MAX(${productRelated.sortOrder}), -1) + 1`.mapWith(
          Number
        ),
      })
      .from(productRelated)
      .where(eq(productRelated.productId, productId));
    return next;
  }

  static async insertProductRelated(
    values: typeof productRelated.$inferInsert,
    executor: DbExecutor = db
  ): Promise<ProductRelatedRow> {
    const [row] = await executor
      .insert(productRelated)
      .values(values)
      .returning();
    return row;
  }

  static async deleteProductRelated(
    productId: number,
    relatedProductId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const deleted = await executor
      .delete(productRelated)
      .where(
        and(
          eq(productRelated.productId, productId),
          eq(productRelated.relatedProductId, relatedProductId)
        )
      )
      .returning({ relatedProductId: productRelated.relatedProductId });
    return deleted.length;
  }

  static async reorderProductRelated(
    productId: number,
    relatedProductIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (relatedProductIds.length === 0) return;
    await executor
      .update(productRelated)
      .set({
        sortOrder: buildSortOrderCase(
          productRelated.relatedProductId,
          relatedProductIds
        ),
      })
      .where(
        and(
          eq(productRelated.productId, productId),
          inArray(productRelated.relatedProductId, [...relatedProductIds])
        )
      );
  }

  static async listSignatures(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<SignatureRow[]> {
    return executor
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

  static async listSignatureProductIds(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await MenuRepository.listSignatures(clientId, executor);
    return rows.map((row) => row.productId);
  }

  static async nextSignatureSortOrder(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ next }] = await executor
      .select({
        next: sql<number>`COALESCE(MAX(${menuSignatures.sortOrder}), -1) + 1`.mapWith(
          Number
        ),
      })
      .from(menuSignatures)
      .where(eq(menuSignatures.clientId, clientId));
    return next;
  }

  static async insertSignature(
    values: typeof menuSignatures.$inferInsert,
    executor: DbExecutor = db
  ): Promise<SignatureRow> {
    const [row] = await executor
      .insert(menuSignatures)
      .values(values)
      .returning();
    return row;
  }

  static async deleteSignature(
    clientId: string,
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const deleted = await executor
      .delete(menuSignatures)
      .where(
        and(
          eq(menuSignatures.clientId, clientId),
          eq(menuSignatures.productId, productId)
        )
      )
      .returning({ productId: menuSignatures.productId });
    return deleted.length;
  }

  static async reorderSignatures(
    clientId: string,
    productIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (productIds.length === 0) return;
    await executor
      .update(menuSignatures)
      .set({
        sortOrder: buildSortOrderCase(menuSignatures.productId, productIds),
      })
      .where(
        and(
          eq(menuSignatures.clientId, clientId),
          inArray(menuSignatures.productId, [...productIds])
        )
      );
  }

  static async listPairings(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<PairingRow[]> {
    return executor
      .select()
      .from(menuPairings)
      .where(eq(menuPairings.clientId, clientId))
      .orderBy(asc(menuPairings.sortOrder), asc(menuPairings.id));
  }

  static async listPairingItemsForClient(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<PairingItemRow[]> {
    return executor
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

  static async listPairingItemProductIds(
    pairingId: number,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ productId: pairingItems.productId })
      .from(pairingItems)
      .where(eq(pairingItems.pairingId, pairingId))
      .orderBy(asc(pairingItems.sortOrder), asc(pairingItems.productId));
    return rows.map((row) => row.productId);
  }

  static async findPairing(
    clientId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<PairingRow | null> {
    const [row] = await executor
      .select()
      .from(menuPairings)
      .where(and(eq(menuPairings.clientId, clientId), eq(menuPairings.id, id)))
      .limit(1);
    return row ?? null;
  }

  static async findPairingItem(
    pairingId: number,
    productId: number,
    executor: DbExecutor = db
  ): Promise<PairingItemRow | null> {
    const [row] = await executor
      .select()
      .from(pairingItems)
      .where(
        and(
          eq(pairingItems.pairingId, pairingId),
          eq(pairingItems.productId, productId)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async listPairingIds(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ id: menuPairings.id })
      .from(menuPairings)
      .where(eq(menuPairings.clientId, clientId));
    return rows.map((row) => row.id);
  }

  static async nextPairingSortOrder(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ next }] = await executor
      .select({
        next: sql<number>`COALESCE(MAX(${menuPairings.sortOrder}), -1) + 1`.mapWith(
          Number
        ),
      })
      .from(menuPairings)
      .where(eq(menuPairings.clientId, clientId));
    return next;
  }

  static async nextPairingItemSortOrder(
    pairingId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [{ next }] = await executor
      .select({
        next: sql<number>`COALESCE(MAX(${pairingItems.sortOrder}), -1) + 1`.mapWith(
          Number
        ),
      })
      .from(pairingItems)
      .where(eq(pairingItems.pairingId, pairingId));
    return next;
  }

  static async insertPairing(
    values: typeof menuPairings.$inferInsert,
    executor: DbExecutor = db
  ): Promise<PairingRow> {
    const [row] = await executor
      .insert(menuPairings)
      .values(values)
      .returning();
    return row;
  }

  static async insertPairingItems(
    values: (typeof pairingItems.$inferInsert)[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (values.length === 0) return;
    await executor.insert(pairingItems).values(values);
  }

  static async insertPairingItem(
    values: typeof pairingItems.$inferInsert,
    executor: DbExecutor = db
  ): Promise<PairingItemRow> {
    const [row] = await executor
      .insert(pairingItems)
      .values(values)
      .returning();
    return row;
  }

  static async updatePairing(
    clientId: string,
    id: number,
    patch: Partial<Pick<PairingRow, "price" | "discount">>,
    executor: DbExecutor = db
  ): Promise<PairingRow | null> {
    const [row] = await executor
      .update(menuPairings)
      .set(patch)
      .where(and(eq(menuPairings.clientId, clientId), eq(menuPairings.id, id)))
      .returning();
    return row ?? null;
  }

  static async deletePairing(
    clientId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const deleted = await executor
      .delete(menuPairings)
      .where(and(eq(menuPairings.clientId, clientId), eq(menuPairings.id, id)))
      .returning({ id: menuPairings.id });
    return deleted.length;
  }

  static async deletePairingItem(
    pairingId: number,
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const deleted = await executor
      .delete(pairingItems)
      .where(
        and(
          eq(pairingItems.pairingId, pairingId),
          eq(pairingItems.productId, productId)
        )
      )
      .returning({ productId: pairingItems.productId });
    return deleted.length;
  }

  static async reorderPairings(
    clientId: string,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (ids.length === 0) return;
    await executor
      .update(menuPairings)
      .set({ sortOrder: buildSortOrderCase(menuPairings.id, ids) })
      .where(
        and(
          eq(menuPairings.clientId, clientId),
          inArray(menuPairings.id, [...ids])
        )
      );
  }

  static async reorderPairingItems(
    pairingId: number,
    productIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (productIds.length === 0) return;
    await executor
      .update(pairingItems)
      .set({
        sortOrder: buildSortOrderCase(pairingItems.productId, productIds),
      })
      .where(
        and(
          eq(pairingItems.pairingId, pairingId),
          inArray(pairingItems.productId, [...productIds])
        )
      );
  }
}
