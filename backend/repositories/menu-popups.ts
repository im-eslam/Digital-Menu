import { eq } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import { menuPopups, type MenuPopup } from "../models/menu-popups.ts";
import { hasDefinedValues } from "./_helpers.ts";

export type InsertMenuPopupValues = typeof menuPopups.$inferInsert;

export type UpdateMenuPopupPatch = Partial<
  Pick<MenuPopup, "enabled" | "image" | "targetUrl" | "delaySeconds">
>;

export class MenuPopupRepository {
  static async getById(
    id: number,
    executor: DbExecutor = db
  ): Promise<MenuPopup | null> {
    const [row] = await executor
      .select()
      .from(menuPopups)
      .where(eq(menuPopups.id, id))
      .limit(1);
    return row ?? null;
  }

  static async getByConfig(
    configId: number,
    executor: DbExecutor = db
  ): Promise<MenuPopup | null> {
    const [row] = await executor
      .select()
      .from(menuPopups)
      .where(eq(menuPopups.configId, configId))
      .limit(1);
    return row ?? null;
  }

  static async insert(
    values: InsertMenuPopupValues,
    executor: DbExecutor = db
  ): Promise<MenuPopup> {
    const [row] = await executor.insert(menuPopups).values(values).returning();
    return row;
  }

  static async update(
    configId: number,
    patch: UpdateMenuPopupPatch,
    executor: DbExecutor = db
  ): Promise<MenuPopup | null> {
    if (!hasDefinedValues(patch)) {
      return MenuPopupRepository.getByConfig(configId, executor);
    }

    const [row] = await executor
      .update(menuPopups)
      .set(patch)
      .where(eq(menuPopups.configId, configId))
      .returning();
    return row ?? null;
  }

  static async delete(
    configId: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuPopups)
      .where(eq(menuPopups.configId, configId))
      .returning({ id: menuPopups.id });
    return rows.length > 0;
  }
}
