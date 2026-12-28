import { and, asc, count, eq, inArray } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import { menuProducts, type MenuProduct } from "../models/menu-products.ts";
import {
  buildNextSortOrder,
  buildSortOrderCase,
  eqOrNull,
  hasDefinedValues,
} from "./_helpers.ts";

export type InsertMenuProductValues = typeof menuProducts.$inferInsert;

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
export type UpdateMenuProductEntry = {
  id: number;
  patch: UpdateMenuProductPatch;
};

export class MenuProductRepository {
  static async list(
    configId: number,
    executor: DbExecutor = db
  ): Promise<MenuProduct[]> {
    return executor
      .select()
      .from(menuProducts)
      .where(eq(menuProducts.configId, configId))
      .orderBy(asc(menuProducts.sortOrder), asc(menuProducts.id));
  }

  static async listByCategory(
    configId: number,
    categoryId: number | null,
    executor: DbExecutor = db
  ): Promise<MenuProduct[]> {
    return executor
      .select()
      .from(menuProducts)
      .where(
        and(
          eq(menuProducts.configId, configId),
          eqOrNull(menuProducts.categoryId, categoryId)
        )
      )
      .orderBy(asc(menuProducts.sortOrder), asc(menuProducts.id));
  }

  static async getById(
    configId: number,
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

  static async exists(
    configId: number,
    id: number,
    executor?: DbExecutor
  ): Promise<boolean>;
  static async exists(
    configId: number,
    ids: readonly number[],
    executor?: DbExecutor
  ): Promise<boolean>;
  static async exists(
    configId: number,
    idOrIds: number | readonly number[],
    executor: DbExecutor = db
  ): Promise<boolean> {
    if (typeof idOrIds === "number") {
      const [row] = await executor
        .select({ id: menuProducts.id })
        .from(menuProducts)
        .where(
          and(eq(menuProducts.configId, configId), eq(menuProducts.id, idOrIds))
        )
        .limit(1);
      return row !== undefined;
    }

    const uniqueIds = [...new Set(idOrIds)];
    if (uniqueIds.length === 0) return true;

    const [row] = await executor
      .select({ total: count() })
      .from(menuProducts)
      .where(
        and(
          eq(menuProducts.configId, configId),
          inArray(menuProducts.id, uniqueIds)
        )
      );
    return (row?.total ?? 0) === uniqueIds.length;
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

  static async insertMany(
    values: readonly InsertMenuProductValues[],
    executor: DbExecutor = db
  ): Promise<MenuProduct[]> {
    if (values.length === 0) return [];

    return executor
      .insert(menuProducts)
      .values([...values])
      .returning();
  }

  static async update(
    configId: number,
    id: number,
    patch: UpdateMenuProductPatch,
    executor: DbExecutor = db
  ): Promise<MenuProduct | null> {
    if (!hasDefinedValues(patch)) {
      return MenuProductRepository.getById(configId, id, executor);
    }

    const [row] = await executor
      .update(menuProducts)
      .set(patch)
      .where(and(eq(menuProducts.configId, configId), eq(menuProducts.id, id)))
      .returning();
    return row ?? null;
  }

  static async updateMany(
    configId: number,
    entries: readonly UpdateMenuProductEntry[],
    executor: DbExecutor = db
  ): Promise<MenuProduct[]> {
    if (entries.length === 0) return [];

    const updated: MenuProduct[] = [];
    for (const entry of entries) {
      const row = await MenuProductRepository.update(
        configId,
        entry.id,
        entry.patch,
        executor
      );
      if (row !== null) updated.push(row);
    }
    return updated;
  }

  static async setUncategorized(
    configId: number,
    categoryId: number,
    executor?: DbExecutor
  ): Promise<number>;
  static async setUncategorized(
    configId: number,
    categoryIds: readonly number[],
    executor?: DbExecutor
  ): Promise<number>;
  static async setUncategorized(
    configId: number,
    categoryIdOrIds: number | readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (typeof categoryIdOrIds === "number") {
      const rows = await executor
        .update(menuProducts)
        .set({ categoryId: null })
        .where(
          and(
            eq(menuProducts.configId, configId),
            eq(menuProducts.categoryId, categoryIdOrIds)
          )
        )
        .returning({ id: menuProducts.id });
      return rows.length;
    }

    if (categoryIdOrIds.length === 0) return 0;

    const rows = await executor
      .update(menuProducts)
      .set({ categoryId: null })
      .where(
        and(
          eq(menuProducts.configId, configId),
          inArray(menuProducts.categoryId, [...categoryIdOrIds])
        )
      )
      .returning({ id: menuProducts.id });
    return rows.length;
  }

  static async delete(
    configId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuProducts)
      .where(and(eq(menuProducts.configId, configId), eq(menuProducts.id, id)))
      .returning({ id: menuProducts.id });
    return rows.length > 0;
  }

  static async deleteMany(
    configId: number,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (ids.length === 0) return 0;

    const rows = await executor
      .delete(menuProducts)
      .where(
        and(
          eq(menuProducts.configId, configId),
          inArray(menuProducts.id, [...ids])
        )
      )
      .returning({ id: menuProducts.id });
    return rows.length;
  }

  static async nextSortOrder(
    configId: number,
    categoryId: number | null,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({ next: buildNextSortOrder(menuProducts.sortOrder) })
      .from(menuProducts)
      .where(
        and(
          eq(menuProducts.configId, configId),
          eqOrNull(menuProducts.categoryId, categoryId)
        )
      );
    return row?.next ?? 0;
  }

  static async reorder(
    configId: number,
    categoryId: number | null,
    orderedIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    const uniqueIds = [...new Set(orderedIds)];
    if (uniqueIds.length === 0) return;

    await executor
      .update(menuProducts)
      .set({ sortOrder: buildSortOrderCase(menuProducts.id, uniqueIds) })
      .where(
        and(
          eq(menuProducts.configId, configId),
          eqOrNull(menuProducts.categoryId, categoryId),
          inArray(menuProducts.id, uniqueIds)
        )
      );
  }
}
