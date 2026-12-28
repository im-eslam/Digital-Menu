import { and, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import { menuAddons, type MenuAddon } from "../models/menu-addons.ts";
import { hasDefinedValues } from "./_helpers.ts";

export type InsertMenuAddonValues = typeof menuAddons.$inferInsert;

export type UpdateMenuAddonPatch = Partial<
  Pick<MenuAddon, "nameEn" | "nameAr" | "price" | "isAvailable">
>;
export type UpdateMenuAddonEntry = {
  id: number;
  patch: UpdateMenuAddonPatch;
};

export class MenuAddonRepository {
  static async list(
    configId: number,
    executor: DbExecutor = db
  ): Promise<MenuAddon[]> {
    return executor
      .select()
      .from(menuAddons)
      .where(eq(menuAddons.configId, configId))
      .orderBy(asc(menuAddons.id));
  }

  static async getById(
    configId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<MenuAddon | null> {
    const [row] = await executor
      .select()
      .from(menuAddons)
      .where(and(eq(menuAddons.configId, configId), eq(menuAddons.id, id)))
      .limit(1);
    return row ?? null;
  }

  static async getByNameEn(
    configId: number,
    nameEn: string,
    executor: DbExecutor = db
  ): Promise<MenuAddon | null> {
    const [row] = await executor
      .select()
      .from(menuAddons)
      .where(
        and(
          eq(menuAddons.configId, configId),
          eq(
            sql`lower(trim(${menuAddons.nameEn}))`,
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
  ): Promise<MenuAddon | null> {
    const [row] = await executor
      .select()
      .from(menuAddons)
      .where(
        and(
          eq(menuAddons.configId, configId),
          eq(
            sql`lower(trim(${menuAddons.nameAr}))`,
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
          sql`lower(trim(${menuAddons.nameEn}))`,
          options.nameEn.trim().toLowerCase()
        )
      );
    }
    if (options.nameAr !== undefined) {
      nameMatches.push(
        eq(
          sql`lower(trim(${menuAddons.nameAr}))`,
          options.nameAr.trim().toLowerCase()
        )
      );
    }
    if (nameMatches.length === 0) return false;

    const conditions = [eq(menuAddons.configId, configId), or(...nameMatches)];
    if (options.excludeId !== undefined) {
      conditions.push(ne(menuAddons.id, options.excludeId));
    }

    const [row] = await executor
      .select({ id: menuAddons.id })
      .from(menuAddons)
      .where(and(...conditions))
      .limit(1);
    return row !== undefined;
  }

  static async insert(
    values: InsertMenuAddonValues,
    executor: DbExecutor = db
  ): Promise<MenuAddon> {
    const [row] = await executor.insert(menuAddons).values(values).returning();
    return row;
  }

  static async insertMany(
    values: readonly InsertMenuAddonValues[],
    executor: DbExecutor = db
  ): Promise<MenuAddon[]> {
    if (values.length === 0) return [];

    return executor
      .insert(menuAddons)
      .values([...values])
      .returning();
  }

  static async update(
    configId: number,
    id: number,
    patch: UpdateMenuAddonPatch,
    executor: DbExecutor = db
  ): Promise<MenuAddon | null> {
    if (!hasDefinedValues(patch)) {
      return MenuAddonRepository.getById(configId, id, executor);
    }

    const [row] = await executor
      .update(menuAddons)
      .set(patch)
      .where(and(eq(menuAddons.configId, configId), eq(menuAddons.id, id)))
      .returning();
    return row ?? null;
  }

  static async updateMany(
    configId: number,
    entries: readonly UpdateMenuAddonEntry[],
    executor: DbExecutor = db
  ): Promise<MenuAddon[]> {
    if (entries.length === 0) return [];

    const updated: MenuAddon[] = [];
    for (const entry of entries) {
      const row = await MenuAddonRepository.update(
        configId,
        entry.id,
        entry.patch,
        executor
      );
      if (row !== null) updated.push(row);
    }
    return updated;
  }

  static async setAvailable(
    configId: number,
    id: number,
    isAvailable: boolean,
    executor: DbExecutor = db
  ): Promise<MenuAddon | null> {
    return MenuAddonRepository.update(configId, id, { isAvailable }, executor);
  }

  static async delete(
    configId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuAddons)
      .where(and(eq(menuAddons.configId, configId), eq(menuAddons.id, id)))
      .returning({ id: menuAddons.id });
    return rows.length > 0;
  }

  static async deleteMany(
    configId: number,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (ids.length === 0) return 0;

    const rows = await executor
      .delete(menuAddons)
      .where(
        and(eq(menuAddons.configId, configId), inArray(menuAddons.id, [...ids]))
      )
      .returning({ id: menuAddons.id });
    return rows.length;
  }

  static async deleteAll(
    configId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const rows = await executor
      .delete(menuAddons)
      .where(eq(menuAddons.configId, configId))
      .returning({ id: menuAddons.id });
    return rows.length;
  }
}
