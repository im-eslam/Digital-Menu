import { and, asc, count, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, type DbExecutor } from "../../lib/db.ts";
import {
  menuProducts,
  type Badge,
  type MenuProduct,
} from "../../models/menu/products.ts";
import { buildSortOrderCase } from "./_helpers.ts";

export type InsertMenuProductValues = {
  configId: string;
  categoryId?: number | null;
  nameEn: string;
  nameAr: string;
  descriptionEn?: string;
  descriptionAr?: string;
  image?: string;
  isAvailable?: boolean;
  badge?: Badge | null;
  sortOrder?: number;
};

export type UpdateMenuProductPatch = Partial<
  Pick<
    MenuProduct,
    | "categoryId"
    | "nameEn"
    | "nameAr"
    | "descriptionEn"
    | "descriptionAr"
    | "image"
    | "isAvailable"
    | "badge"
    | "sortOrder"
  >
>;

function categoryFilter(categoryId: number | null) {
  return categoryId === null
    ? isNull(menuProducts.categoryId)
    : eq(menuProducts.categoryId, categoryId);
}

export class MenuProductRepository {
  static async listByConfig(
    configId: string,
    categoryId?: number | null,
    executor: DbExecutor = db
  ): Promise<MenuProduct[]> {
    const conditions = [eq(menuProducts.configId, configId)];
    if (categoryId !== undefined) {
      conditions.push(categoryFilter(categoryId));
    }

    return executor
      .select()
      .from(menuProducts)
      .where(and(...conditions))
      .orderBy(asc(menuProducts.sortOrder), asc(menuProducts.id));
  }

  static async listIdsByCategory(
    configId: string,
    categoryId: number | null,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ id: menuProducts.id })
      .from(menuProducts)
      .where(
        and(eq(menuProducts.configId, configId), categoryFilter(categoryId))
      )
      .orderBy(asc(menuProducts.sortOrder), asc(menuProducts.id));
    return rows.map((row) => row.id);
  }

  static async getById(
    configId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<MenuProduct | null> {
    const [row] = await executor
      .select()
      .from(menuProducts)
      .where(and(eq(menuProducts.configId, configId), eq(menuProducts.id, id)))
      .limit(1);
    return row ?? null;
  }

  static async countByCategory(
    configId: string,
    categoryId: number | null,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({ total: count() })
      .from(menuProducts)
      .where(
        and(eq(menuProducts.configId, configId), categoryFilter(categoryId))
      );
    return row?.total ?? 0;
  }

  static async countByIds(
    configId: string,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (ids.length === 0) return 0;

    const [row] = await executor
      .select({ total: count() })
      .from(menuProducts)
      .where(
        and(
          eq(menuProducts.configId, configId),
          inArray(menuProducts.id, [...ids])
        )
      );
    return row?.total ?? 0;
  }

  static async nextSortOrder(
    configId: string,
    categoryId: number | null,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({
        next: sql<number>`coalesce(max(${menuProducts.sortOrder}) + 1, 0)`,
      })
      .from(menuProducts)
      .where(
        and(eq(menuProducts.configId, configId), categoryFilter(categoryId))
      );
    return row?.next ?? 0;
  }

  static async insert(
    values: InsertMenuProductValues,
    executor: DbExecutor = db
  ): Promise<MenuProduct> {
    const [row] = await executor
      .insert(menuProducts)
      .values(values)
      .returning();
    return row;
  }

  static async update(
    configId: string,
    id: number,
    patch: UpdateMenuProductPatch,
    executor: DbExecutor = db
  ): Promise<MenuProduct | null> {
    const [row] = await executor
      .update(menuProducts)
      .set(patch)
      .where(and(eq(menuProducts.configId, configId), eq(menuProducts.id, id)))
      .returning();
    return row ?? null;
  }

  static async delete(
    configId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuProducts)
      .where(and(eq(menuProducts.configId, configId), eq(menuProducts.id, id)))
      .returning({ id: menuProducts.id });
    return rows.length > 0;
  }

  static async reorderByCategory(
    configId: string,
    categoryId: number | null,
    orderedIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (orderedIds.length === 0) return;

    await executor
      .update(menuProducts)
      .set({ sortOrder: buildSortOrderCase(menuProducts.id, orderedIds) })
      .where(
        and(
          eq(menuProducts.configId, configId),
          categoryFilter(categoryId),
          inArray(menuProducts.id, [...orderedIds])
        )
      );
  }
}
