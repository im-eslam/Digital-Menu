import { and, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { db, type DbExecutor } from "../../lib/db.ts";
import {
  menuCategories,
  type MenuCategory,
} from "../../models/menu/categories.ts";
import { buildSortOrderCase } from "./_helpers.ts";

export type InsertMenuCategoryValues = {
  configId: string;
  nameEn: string;
  nameAr: string;
  sortOrder?: number;
};

export type UpdateMenuCategoryPatch = Partial<
  Pick<MenuCategory, "nameEn" | "nameAr" | "sortOrder">
>;

export class MenuCategoryRepository {
  static async listByConfig(
    configId: string,
    executor: DbExecutor = db
  ): Promise<MenuCategory[]> {
    return executor
      .select()
      .from(menuCategories)
      .where(eq(menuCategories.configId, configId))
      .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.id));
  }

  static async getById(
    configId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<MenuCategory | null> {
    const [row] = await executor
      .select()
      .from(menuCategories)
      .where(
        and(eq(menuCategories.configId, configId), eq(menuCategories.id, id))
      )
      .limit(1);
    return row ?? null;
  }

  static async isNameTaken(
    configId: string,
    options: { nameEn?: string; nameAr?: string; excludeId?: number },
    executor: DbExecutor = db
  ): Promise<boolean> {
    const nameMatches = [];
    if (options.nameEn !== undefined) {
      nameMatches.push(
        eq(
          sql`lower(trim(${menuCategories.nameEn}))`,
          options.nameEn.trim().toLowerCase()
        )
      );
    }
    if (options.nameAr !== undefined) {
      nameMatches.push(
        eq(
          sql`lower(trim(${menuCategories.nameAr}))`,
          options.nameAr.trim().toLowerCase()
        )
      );
    }
    if (nameMatches.length === 0) return false;

    const conditions = [
      eq(menuCategories.configId, configId),
      or(...nameMatches),
    ];
    if (options.excludeId !== undefined) {
      conditions.push(ne(menuCategories.id, options.excludeId));
    }

    const [row] = await executor
      .select({ id: menuCategories.id })
      .from(menuCategories)
      .where(and(...conditions))
      .limit(1);
    return row !== undefined;
  }

  static async insert(
    values: InsertMenuCategoryValues,
    executor: DbExecutor = db
  ): Promise<MenuCategory> {
    const [row] = await executor
      .insert(menuCategories)
      .values(values)
      .returning();
    return row;
  }

  static async update(
    configId: string,
    id: number,
    patch: UpdateMenuCategoryPatch,
    executor: DbExecutor = db
  ): Promise<MenuCategory | null> {
    const [row] = await executor
      .update(menuCategories)
      .set(patch)
      .where(
        and(eq(menuCategories.configId, configId), eq(menuCategories.id, id))
      )
      .returning();
    return row ?? null;
  }

  static async delete(
    configId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuCategories)
      .where(
        and(eq(menuCategories.configId, configId), eq(menuCategories.id, id))
      )
      .returning({ id: menuCategories.id });
    return rows.length > 0;
  }

  static async nextSortOrder(
    configId: string,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({
        next: sql<number>`coalesce(max(${menuCategories.sortOrder}) + 1, 0)`,
      })
      .from(menuCategories)
      .where(eq(menuCategories.configId, configId));
    return row?.next ?? 0;
  }

  static async reorder(
    configId: string,
    orderedIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (orderedIds.length === 0) return;

    await executor
      .update(menuCategories)
      .set({ sortOrder: buildSortOrderCase(menuCategories.id, orderedIds) })
      .where(
        and(
          eq(menuCategories.configId, configId),
          inArray(menuCategories.id, [...orderedIds])
        )
      );
  }
}
