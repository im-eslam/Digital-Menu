import { and, asc, eq, getTableColumns, inArray, isNull } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import {
  menuProductPrices,
  type MenuProductPrice,
} from "../models/menu-product-prices.ts";
import { menuProducts } from "../models/menu-products.ts";
import {
  buildNextSortOrder,
  buildSortOrderCase,
  eqOrNull,
  hasDefinedValues,
} from "./_helpers.ts";

export type InsertMenuProductPriceValues =
  typeof menuProductPrices.$inferInsert;

export type UpdateMenuProductPricePatch = Partial<
  Pick<
    MenuProductPrice,
    "nameEn" | "nameAr" | "price" | "discount" | "sortOrder"
  >
>;
export type UpdateMenuProductPriceEntry = {
  id: number;
  patch: UpdateMenuProductPricePatch;
};

export class MenuProductPriceRepository {
  static async list(
    configId: number,
    executor: DbExecutor = db
  ): Promise<MenuProductPrice[]> {
    return executor
      .select()
      .from(menuProductPrices)
      .where(eq(menuProductPrices.configId, configId))
      .orderBy(
        asc(menuProductPrices.productId),
        asc(menuProductPrices.sortOrder),
        asc(menuProductPrices.id)
      );
  }

  static async listByCategory(
    configId: number,
    categoryId: number | null,
    executor: DbExecutor = db
  ): Promise<MenuProductPrice[]> {
    return executor
      .select(getTableColumns(menuProductPrices))
      .from(menuProductPrices)
      .innerJoin(menuProducts, eq(menuProductPrices.productId, menuProducts.id))
      .where(
        and(
          eq(menuProducts.configId, configId),
          eqOrNull(menuProducts.categoryId, categoryId)
        )
      )
      .orderBy(
        asc(menuProductPrices.productId),
        asc(menuProductPrices.sortOrder),
        asc(menuProductPrices.id)
      );
  }

  static async listByProduct(
    productId: number,
    executor: DbExecutor = db
  ): Promise<MenuProductPrice[]> {
    return executor
      .select()
      .from(menuProductPrices)
      .where(eq(menuProductPrices.productId, productId))
      .orderBy(asc(menuProductPrices.sortOrder), asc(menuProductPrices.id));
  }

  static async getById(
    productId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<MenuProductPrice | null> {
    const [row] = await executor
      .select()
      .from(menuProductPrices)
      .where(
        and(
          eq(menuProductPrices.productId, productId),
          eq(menuProductPrices.id, id)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async getUnlabeledByProduct(
    productId: number,
    executor: DbExecutor = db
  ): Promise<MenuProductPrice | null> {
    const [row] = await executor
      .select()
      .from(menuProductPrices)
      .where(
        and(
          eq(menuProductPrices.productId, productId),
          isNull(menuProductPrices.nameEn)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async insert(
    values: InsertMenuProductPriceValues,
    executor: DbExecutor = db
  ): Promise<MenuProductPrice> {
    const [row] = await executor
      .insert(menuProductPrices)
      .values(values)
      .returning();
    return row;
  }

  static async insertMany(
    values: readonly InsertMenuProductPriceValues[],
    executor: DbExecutor = db
  ): Promise<MenuProductPrice[]> {
    if (values.length === 0) return [];

    return executor
      .insert(menuProductPrices)
      .values([...values])
      .returning();
  }

  static async update(
    productId: number,
    id: number,
    patch: UpdateMenuProductPricePatch,
    executor: DbExecutor = db
  ): Promise<MenuProductPrice | null> {
    if (!hasDefinedValues(patch)) {
      return MenuProductPriceRepository.getById(productId, id, executor);
    }

    const [row] = await executor
      .update(menuProductPrices)
      .set(patch)
      .where(
        and(
          eq(menuProductPrices.productId, productId),
          eq(menuProductPrices.id, id)
        )
      )
      .returning();
    return row ?? null;
  }

  static async updateMany(
    productId: number,
    entries: readonly UpdateMenuProductPriceEntry[],
    executor: DbExecutor = db
  ): Promise<MenuProductPrice[]> {
    if (entries.length === 0) return [];

    const updated: MenuProductPrice[] = [];
    for (const entry of entries) {
      const row = await MenuProductPriceRepository.update(
        productId,
        entry.id,
        entry.patch,
        executor
      );
      if (row !== null) updated.push(row);
    }
    return updated;
  }

  static async delete(
    productId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuProductPrices)
      .where(
        and(
          eq(menuProductPrices.productId, productId),
          eq(menuProductPrices.id, id)
        )
      )
      .returning({ id: menuProductPrices.id });
    return rows.length > 0;
  }

  static async deleteMany(
    productId: number,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (ids.length === 0) return 0;

    const rows = await executor
      .delete(menuProductPrices)
      .where(
        and(
          eq(menuProductPrices.productId, productId),
          inArray(menuProductPrices.id, [...ids])
        )
      )
      .returning({ id: menuProductPrices.id });
    return rows.length;
  }

  static async nextSortOrder(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({ next: buildNextSortOrder(menuProductPrices.sortOrder) })
      .from(menuProductPrices)
      .where(eq(menuProductPrices.productId, productId));
    return row?.next ?? 0;
  }

  static async reorder(
    productId: number,
    orderedIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    const uniqueIds = [...new Set(orderedIds)];
    if (uniqueIds.length === 0) return;

    await executor
      .update(menuProductPrices)
      .set({ sortOrder: buildSortOrderCase(menuProductPrices.id, uniqueIds) })
      .where(
        and(
          eq(menuProductPrices.productId, productId),
          inArray(menuProductPrices.id, uniqueIds)
        )
      );
  }
}
