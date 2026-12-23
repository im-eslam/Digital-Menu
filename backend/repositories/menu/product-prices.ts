import {
  and,
  asc,
  eq,
  getTableColumns,
  inArray,
  isNull,
  ne,
  sql,
} from "drizzle-orm";
import { db, type DbExecutor } from "../../lib/db.ts";
import {
  menuProductPrices,
  type MenuProductPrice,
} from "../../models/menu/product-prices.ts";
import { menuProducts } from "../../models/menu/products.ts";
import { buildSortOrderCase } from "./_helpers.ts";

export type InsertMenuProductPriceValues = {
  productId: number;
  nameEn?: string | null;
  nameAr?: string | null;
  price: number;
  discount?: number;
  sortOrder?: number;
};

export type UpdateMenuProductPricePatch = Partial<
  Pick<
    MenuProductPrice,
    "nameEn" | "nameAr" | "price" | "discount" | "sortOrder"
  >
>;

export class MenuProductPriceRepository {
  static async listByConfig(
    configId: string,
    categoryId?: number | null,
    executor: DbExecutor = db
  ): Promise<MenuProductPrice[]> {
    const conditions = [eq(menuProducts.configId, configId)];
    if (categoryId !== undefined) {
      conditions.push(
        categoryId === null
          ? isNull(menuProducts.categoryId)
          : eq(menuProducts.categoryId, categoryId)
      );
    }

    return executor
      .select(getTableColumns(menuProductPrices))
      .from(menuProductPrices)
      .innerJoin(menuProducts, eq(menuProductPrices.productId, menuProducts.id))
      .where(and(...conditions))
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

  static async listIdsByProduct(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ id: menuProductPrices.id })
      .from(menuProductPrices)
      .where(eq(menuProductPrices.productId, productId))
      .orderBy(asc(menuProductPrices.sortOrder), asc(menuProductPrices.id));
    return rows.map((row) => row.id);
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

  static async hasUnlabeled(
    productId: number,
    excludeId?: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const conditions = [
      eq(menuProductPrices.productId, productId),
      isNull(menuProductPrices.nameEn),
    ];
    if (excludeId !== undefined) {
      conditions.push(ne(menuProductPrices.id, excludeId));
    }

    const [row] = await executor
      .select({ id: menuProductPrices.id })
      .from(menuProductPrices)
      .where(and(...conditions))
      .limit(1);
    return row !== undefined;
  }

  static async nextSortOrder(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({
        next: sql<number>`coalesce(max(${menuProductPrices.sortOrder}) + 1, 0)`,
      })
      .from(menuProductPrices)
      .where(eq(menuProductPrices.productId, productId));
    return row?.next ?? 0;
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

  static async update(
    productId: number,
    id: number,
    patch: UpdateMenuProductPricePatch,
    executor: DbExecutor = db
  ): Promise<MenuProductPrice | null> {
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

  static async reorder(
    productId: number,
    orderedIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (orderedIds.length === 0) return;

    await executor
      .update(menuProductPrices)
      .set({ sortOrder: buildSortOrderCase(menuProductPrices.id, orderedIds) })
      .where(
        and(
          eq(menuProductPrices.productId, productId),
          inArray(menuProductPrices.id, [...orderedIds])
        )
      );
  }
}
