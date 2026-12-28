import { and, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import {
  menuCategories,
  type MenuCategory,
} from "../models/menu-categories.ts";
import {
  buildNextSortOrder,
  buildSortOrderCase,
  hasDefinedValues,
} from "./_helpers.ts";

export type InsertMenuCategoryValues = typeof menuCategories.$inferInsert;

export type UpdateMenuCategoryPatch = Partial<
  Pick<MenuCategory, "nameEn" | "nameAr" | "sortOrder">
>;
export type UpdateMenuCategoryEntry = {
  id: number;
  patch: UpdateMenuCategoryPatch;
};

export class MenuCategoryRepository {
  static async list(
    configId: number,
    executor: DbExecutor = db
  ): Promise<MenuCategory[]> {
    return executor
      .select()
      .from(menuCategories)
      .where(eq(menuCategories.configId, configId))
      .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.id));
  }

  static async getById(
    configId: number,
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

  static async getByNameEn(
    configId: number,
    nameEn: string,
    executor: DbExecutor = db
  ): Promise<MenuCategory | null> {
    const [row] = await executor
      .select()
      .from(menuCategories)
      .where(
        and(
          eq(menuCategories.configId, configId),
          eq(
            sql`lower(trim(${menuCategories.nameEn}))`,
            nameEn.trim().toLowerCase()
          )
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async getByNameAr(
    configId: number,
    nameAr: string,
    executor: DbExecutor = db
  ): Promise<MenuCategory | null> {
    const [row] = await executor
      .select()
      .from(menuCategories)
      .where(
        and(
          eq(menuCategories.configId, configId),
          eq(
            sql`lower(trim(${menuCategories.nameAr}))`,
            nameAr.trim().toLowerCase()
          )
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async isNameTaken(
    configId: number,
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

  static async insertMany(
    values: readonly InsertMenuCategoryValues[],
    executor: DbExecutor = db
  ): Promise<MenuCategory[]> {
    if (values.length === 0) return [];

    return executor
      .insert(menuCategories)
      .values([...values])
      .returning();
  }

  static async update(
    configId: number,
    id: number,
    patch: UpdateMenuCategoryPatch,
    executor: DbExecutor = db
  ): Promise<MenuCategory | null> {
    if (!hasDefinedValues(patch)) {
      return MenuCategoryRepository.getById(configId, id, executor);
    }

    const [row] = await executor
      .update(menuCategories)
      .set(patch)
      .where(
        and(eq(menuCategories.configId, configId), eq(menuCategories.id, id))
      )
      .returning();
    return row ?? null;
  }

  static async updateMany(
    configId: number,
    entries: readonly UpdateMenuCategoryEntry[],
    executor: DbExecutor = db
  ): Promise<MenuCategory[]> {
    if (entries.length === 0) return [];

    const updated: MenuCategory[] = [];
    for (const entry of entries) {
      const row = await MenuCategoryRepository.update(
        configId,
        entry.id,
        entry.patch,
        executor
      );
      if (row !== null) updated.push(row);
    }
    return updated;
  }

  static async delete(
    configId: number,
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

  static async deleteMany(
    configId: number,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (ids.length === 0) return 0;

    const rows = await executor
      .delete(menuCategories)
      .where(
        and(
          eq(menuCategories.configId, configId),
          inArray(menuCategories.id, [...ids])
        )
      )
      .returning({ id: menuCategories.id });
    return rows.length;
  }

  static async deleteAll(
    configId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const rows = await executor
      .delete(menuCategories)
      .where(eq(menuCategories.configId, configId))
      .returning({ id: menuCategories.id });
    return rows.length;
  }

  static async nextSortOrder(
    configId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({ next: buildNextSortOrder(menuCategories.sortOrder) })
      .from(menuCategories)
      .where(eq(menuCategories.configId, configId));
    return row?.next ?? 0;
  }

  static async reorder(
    configId: number,
    orderedIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    const uniqueIds = [...new Set(orderedIds)];
    if (uniqueIds.length === 0) return;

    await executor
      .update(menuCategories)
      .set({ sortOrder: buildSortOrderCase(menuCategories.id, uniqueIds) })
      .where(
        and(
          eq(menuCategories.configId, configId),
          inArray(menuCategories.id, uniqueIds)
        )
      );
  }
}
