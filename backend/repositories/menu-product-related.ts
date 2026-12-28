import { and, asc, eq, getTableColumns, inArray } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import {
  menuProductRelated,
  type MenuProductRelated,
} from "../models/menu-product-related.ts";
import { menuProducts } from "../models/menu-products.ts";
import {
  buildNextSortOrder,
  buildSortOrderCase,
  eqOrNull,
  hasDefinedValues,
} from "./_helpers.ts";

export type InsertMenuProductRelatedValues =
  typeof menuProductRelated.$inferInsert;

export type UpdateMenuProductRelatedPatch = Partial<
  Pick<MenuProductRelated, "sortOrder">
>;
export type UpdateMenuProductRelatedEntry = {
  relatedProductId: number;
  patch: UpdateMenuProductRelatedPatch;
};

export class MenuProductRelatedRepository {
  static async list(
    configId: number,
    executor: DbExecutor = db
  ): Promise<MenuProductRelated[]> {
    return executor
      .select()
      .from(menuProductRelated)
      .where(eq(menuProductRelated.configId, configId))
      .orderBy(
        asc(menuProductRelated.productId),
        asc(menuProductRelated.sortOrder),
        asc(menuProductRelated.id)
      );
  }

  static async listByCategory(
    configId: number,
    categoryId: number | null,
    executor: DbExecutor = db
  ): Promise<MenuProductRelated[]> {
    return executor
      .select(getTableColumns(menuProductRelated))
      .from(menuProductRelated)
      .innerJoin(
        menuProducts,
        eq(menuProductRelated.productId, menuProducts.id)
      )
      .where(
        and(
          eq(menuProducts.configId, configId),
          eqOrNull(menuProducts.categoryId, categoryId)
        )
      )
      .orderBy(
        asc(menuProductRelated.productId),
        asc(menuProductRelated.sortOrder),
        asc(menuProductRelated.id)
      );
  }

  static async listByProduct(
    productId: number,
    executor: DbExecutor = db
  ): Promise<MenuProductRelated[]> {
    return executor
      .select()
      .from(menuProductRelated)
      .where(eq(menuProductRelated.productId, productId))
      .orderBy(asc(menuProductRelated.sortOrder), asc(menuProductRelated.id));
  }

  static async listByRelated(
    relatedProductId: number,
    executor: DbExecutor = db
  ): Promise<MenuProductRelated[]> {
    return executor
      .select()
      .from(menuProductRelated)
      .where(eq(menuProductRelated.relatedProductId, relatedProductId))
      .orderBy(asc(menuProductRelated.productId), asc(menuProductRelated.id));
  }

  static async getById(
    productId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<MenuProductRelated | null> {
    const [row] = await executor
      .select()
      .from(menuProductRelated)
      .where(
        and(
          eq(menuProductRelated.productId, productId),
          eq(menuProductRelated.id, id)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async getByProductAndRelated(
    productId: number,
    relatedProductId: number,
    executor: DbExecutor = db
  ): Promise<MenuProductRelated | null> {
    const [row] = await executor
      .select()
      .from(menuProductRelated)
      .where(
        and(
          eq(menuProductRelated.productId, productId),
          eq(menuProductRelated.relatedProductId, relatedProductId)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async insert(
    values: InsertMenuProductRelatedValues,
    executor: DbExecutor = db
  ): Promise<MenuProductRelated> {
    const [row] = await executor
      .insert(menuProductRelated)
      .values(values)
      .returning();
    return row;
  }

  static async insertMany(
    values: readonly InsertMenuProductRelatedValues[],
    executor: DbExecutor = db
  ): Promise<MenuProductRelated[]> {
    if (values.length === 0) return [];

    return executor
      .insert(menuProductRelated)
      .values([...values])
      .returning();
  }

  static async update(
    productId: number,
    relatedProductId: number,
    patch: UpdateMenuProductRelatedPatch,
    executor: DbExecutor = db
  ): Promise<MenuProductRelated | null> {
    if (!hasDefinedValues(patch)) {
      return MenuProductRelatedRepository.getByProductAndRelated(
        productId,
        relatedProductId,
        executor
      );
    }

    const [row] = await executor
      .update(menuProductRelated)
      .set(patch)
      .where(
        and(
          eq(menuProductRelated.productId, productId),
          eq(menuProductRelated.relatedProductId, relatedProductId)
        )
      )
      .returning();
    return row ?? null;
  }

  static async updateMany(
    productId: number,
    entries: readonly UpdateMenuProductRelatedEntry[],
    executor: DbExecutor = db
  ): Promise<MenuProductRelated[]> {
    if (entries.length === 0) return [];

    const updated: MenuProductRelated[] = [];
    for (const entry of entries) {
      const row = await MenuProductRelatedRepository.update(
        productId,
        entry.relatedProductId,
        entry.patch,
        executor
      );
      if (row !== null) updated.push(row);
    }
    return updated;
  }

  static async delete(
    productId: number,
    relatedProductId: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuProductRelated)
      .where(
        and(
          eq(menuProductRelated.productId, productId),
          eq(menuProductRelated.relatedProductId, relatedProductId)
        )
      )
      .returning({ id: menuProductRelated.id });
    return rows.length > 0;
  }

  static async deleteMany(
    productId: number,
    relatedProductIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (relatedProductIds.length === 0) return 0;

    const rows = await executor
      .delete(menuProductRelated)
      .where(
        and(
          eq(menuProductRelated.productId, productId),
          inArray(menuProductRelated.relatedProductId, [...relatedProductIds])
        )
      )
      .returning({ id: menuProductRelated.id });
    return rows.length;
  }

  static async nextSortOrder(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({ next: buildNextSortOrder(menuProductRelated.sortOrder) })
      .from(menuProductRelated)
      .where(eq(menuProductRelated.productId, productId));
    return row?.next ?? 0;
  }

  static async reorder(
    productId: number,
    orderedRelatedProductIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    const uniqueRelatedProductIds = [...new Set(orderedRelatedProductIds)];
    if (uniqueRelatedProductIds.length === 0) return;

    await executor
      .update(menuProductRelated)
      .set({
        sortOrder: buildSortOrderCase(
          menuProductRelated.relatedProductId,
          uniqueRelatedProductIds
        ),
      })
      .where(
        and(
          eq(menuProductRelated.productId, productId),
          inArray(menuProductRelated.relatedProductId, uniqueRelatedProductIds)
        )
      );
  }
}
