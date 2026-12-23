import { eq, sql } from "drizzle-orm";
import { db, type DbExecutor } from "../../lib/db.ts";
import { menuConfig, type MenuConfig } from "../../models/menu/config.ts";

export type InsertMenuConfigValues = {
  clientId: string;
  currency: string;
};

export type UpdateMenuConfigPatch = Partial<Pick<MenuConfig, "currency">>;

export class MenuConfigRepository {
  static async getById(
    configId: string,
    executor: DbExecutor = db
  ): Promise<MenuConfig | null> {
    const [row] = await executor
      .select()
      .from(menuConfig)
      .where(eq(menuConfig.clientId, configId))
      .limit(1);
    return row ?? null;
  }

  static async exists(
    configId: string,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const [row] = await executor
      .select({ clientId: menuConfig.clientId })
      .from(menuConfig)
      .where(eq(menuConfig.clientId, configId))
      .limit(1);
    return row !== undefined;
  }

  static async insert(
    values: InsertMenuConfigValues,
    executor: DbExecutor = db
  ): Promise<MenuConfig> {
    const [row] = await executor.insert(menuConfig).values(values).returning();
    return row;
  }

  static async update(
    configId: string,
    patch: UpdateMenuConfigPatch,
    executor: DbExecutor = db
  ): Promise<MenuConfig | null> {
    const [row] = await executor
      .update(menuConfig)
      .set({ ...patch, updatedAt: sql`clock_timestamp()` })
      .where(eq(menuConfig.clientId, configId))
      .returning();
    return row ?? null;
  }

  static async touch(
    configId: string,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const [row] = await executor
      .update(menuConfig)
      .set({ updatedAt: sql`clock_timestamp()` })
      .where(eq(menuConfig.clientId, configId))
      .returning({ clientId: menuConfig.clientId });
    return row !== undefined;
  }

  static async delete(
    configId: string,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuConfig)
      .where(eq(menuConfig.clientId, configId))
      .returning({ clientId: menuConfig.clientId });
    return rows.length > 0;
  }
}
