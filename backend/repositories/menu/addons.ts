import { and, asc, eq } from "drizzle-orm";
import { db, type DbExecutor } from "../../lib/db.ts";
import { menuAddons, type MenuAddon } from "../../models/menu/addons.ts";

export type InsertMenuAddonValues = {
  configId: string;
  nameEn: string;
  nameAr: string;
  price: number;
  isAvailable?: boolean;
};

export type UpdateMenuAddonPatch = Partial<
  Pick<MenuAddon, "nameEn" | "nameAr" | "price" | "isAvailable">
>;

export class MenuAddonRepository {
  static async listByConfig(
    configId: string,
    executor: DbExecutor = db
  ): Promise<MenuAddon[]> {
    return executor
      .select()
      .from(menuAddons)
      .where(eq(menuAddons.configId, configId))
      .orderBy(asc(menuAddons.id));
  }

  static async getById(
    configId: string,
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

  static async insert(
    values: InsertMenuAddonValues,
    executor: DbExecutor = db
  ): Promise<MenuAddon> {
    const [row] = await executor.insert(menuAddons).values(values).returning();
    return row;
  }

  static async update(
    configId: string,
    id: number,
    patch: UpdateMenuAddonPatch,
    executor: DbExecutor = db
  ): Promise<MenuAddon | null> {
    const [row] = await executor
      .update(menuAddons)
      .set(patch)
      .where(and(eq(menuAddons.configId, configId), eq(menuAddons.id, id)))
      .returning();
    return row ?? null;
  }

  static async delete(
    configId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuAddons)
      .where(and(eq(menuAddons.configId, configId), eq(menuAddons.id, id)))
      .returning({ id: menuAddons.id });
    return rows.length > 0;
  }
}
