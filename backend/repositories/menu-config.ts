import { asc, eq, sql } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import { menuConfig, type MenuConfig } from "../models/menu-config.ts";
import { hasDefinedValues } from "./_helpers.ts";

export type InsertMenuConfigValues = Omit<
  typeof menuConfig.$inferInsert,
  "updatedAt"
>;

export type UpdateMenuConfigPatch = Partial<Pick<MenuConfig, "currency">>;

export class MenuConfigRepository {
  static async list(executor: DbExecutor = db): Promise<MenuConfig[]> {
    return executor.select().from(menuConfig).orderBy(asc(menuConfig.id));
  }

  static async getById(
    id: number,
    executor: DbExecutor = db
  ): Promise<MenuConfig | null> {
    const [row] = await executor
      .select()
      .from(menuConfig)
      .where(eq(menuConfig.id, id))
      .limit(1);
    return row ?? null;
  }

  static async getByClientId(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<MenuConfig | null> {
    const [row] = await executor
      .select()
      .from(menuConfig)
      .where(eq(menuConfig.clientId, clientId))
      .limit(1);
    return row ?? null;
  }

  static async exists(id: number, executor: DbExecutor = db): Promise<boolean> {
    const [row] = await executor
      .select({ id: menuConfig.id })
      .from(menuConfig)
      .where(eq(menuConfig.id, id))
      .limit(1);
    return row !== undefined;
  }

  static async existsByClientId(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const [row] = await executor
      .select({ id: menuConfig.id })
      .from(menuConfig)
      .where(eq(menuConfig.clientId, clientId))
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
    id: number,
    patch: UpdateMenuConfigPatch,
    executor: DbExecutor = db
  ): Promise<MenuConfig | null> {
    if (!hasDefinedValues(patch)) {
      return MenuConfigRepository.getById(id, executor);
    }

    const [row] = await executor
      .update(menuConfig)
      .set({ ...patch, updatedAt: sql`clock_timestamp()` })
      .where(eq(menuConfig.id, id))
      .returning();
    return row ?? null;
  }

  static async touch(id: number, executor: DbExecutor = db): Promise<boolean> {
    const [row] = await executor
      .update(menuConfig)
      .set({ updatedAt: sql`clock_timestamp()` })
      .where(eq(menuConfig.id, id))
      .returning({ id: menuConfig.id });
    return row !== undefined;
  }

  static async delete(id: number, executor: DbExecutor = db): Promise<boolean> {
    const rows = await executor
      .delete(menuConfig)
      .where(eq(menuConfig.id, id))
      .returning({ id: menuConfig.id });
    return rows.length > 0;
  }
}
