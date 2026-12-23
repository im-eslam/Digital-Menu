import {
  and,
  asc,
  eq,
  getTableColumns,
  inArray,
  isNull,
  sql,
} from "drizzle-orm";
import { db, type DbExecutor } from "../../lib/db.ts";
import {
  menuProductRelated,
  type MenuProductRelated,
} from "../../models/menu/product-related.ts";
import { menuProducts } from "../../models/menu/products.ts";
import { buildSortOrderCase } from "./_helpers.ts";

export type InsertMenuProductRelatedValues = {
  productId: number;
  relatedProductId: number;
  sortOrder?: number;
};

export type UpdateMenuProductRelatedPatch = Partial<
  Pick<MenuProductRelated, "relatedProductId" | "sortOrder">
>;

export class MenuProductRelatedRepository {
  static async listByConfig(
    configId: string,
    executor: DbExecutor = db
  ): Promise<MenuProductRelated[]> {
    return executor
      .select(getTableColumns(menuProductRelated))
      .from(menuProductRelated)
      .innerJoin(
        menuProducts,
        eq(menuProductRelated.productId, menuProducts.id)
      )
      .where(eq(menuProducts.configId, configId))
      .orderBy(
        asc(menuProductRelated.productId),
        asc(menuProductRelated.sortOrder),
        asc(menuProductRelated.id)
      );
  }

  static async listByCategory(
    configId: string,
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
          categoryId === null
            ? isNull(menuProducts.categoryId)
            : eq(menuProducts.categoryId, categoryId)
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

  static async update(
    productId: number,
    relatedProductId: number,
    patch: UpdateMenuProductRelatedPatch,
    executor: DbExecutor = db
  ): Promise<MenuProductRelated | null> {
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

  static async nextSortOrder(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({
        next: sql<number>`coalesce(max(${menuProductRelated.sortOrder}) + 1, 0)`,
      })
      .from(menuProductRelated)
      .where(eq(menuProductRelated.productId, productId));
    return row?.next ?? 0;
  }

  static async reorder(
    productId: number,
    orderedRelatedIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (orderedRelatedIds.length === 0) return;

    await executor
      .update(menuProductRelated)
      .set({
        sortOrder: buildSortOrderCase(
          menuProductRelated.relatedProductId,
          orderedRelatedIds
        ),
      })
      .where(
        and(
          eq(menuProductRelated.productId, productId),
          inArray(menuProductRelated.relatedProductId, [...orderedRelatedIds])
        )
      );
  }
}
