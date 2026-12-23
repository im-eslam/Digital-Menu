import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, type DbExecutor } from "../../lib/db.ts";
import { menuPairings, type MenuPairing } from "../../models/menu/pairings.ts";
import { buildSortOrderCase } from "./_helpers.ts";

export type InsertMenuPairingValues = {
  configId: string;
  price: number;
  discount?: number;
  sortOrder?: number;
};

export type UpdateMenuPairingPatch = Partial<
  Pick<MenuPairing, "price" | "discount" | "sortOrder">
>;

export class MenuPairingRepository {
  static async listByConfig(
    configId: string,
    executor: DbExecutor = db
  ): Promise<MenuPairing[]> {
    return executor
      .select()
      .from(menuPairings)
      .where(eq(menuPairings.configId, configId))
      .orderBy(asc(menuPairings.sortOrder), asc(menuPairings.id));
  }

  static async listIds(
    configId: string,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ id: menuPairings.id })
      .from(menuPairings)
      .where(eq(menuPairings.configId, configId))
      .orderBy(asc(menuPairings.sortOrder), asc(menuPairings.id));
    return rows.map((row) => row.id);
  }

  static async getById(
    configId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<MenuPairing | null> {
    const [row] = await executor
      .select()
      .from(menuPairings)
      .where(and(eq(menuPairings.configId, configId), eq(menuPairings.id, id)))
      .limit(1);
    return row ?? null;
  }

  static async nextSortOrder(
    configId: string,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({
        next: sql<number>`coalesce(max(${menuPairings.sortOrder}) + 1, 0)`,
      })
      .from(menuPairings)
      .where(eq(menuPairings.configId, configId));
    return row?.next ?? 0;
  }

  static async insert(
    values: InsertMenuPairingValues,
    executor: DbExecutor = db
  ): Promise<MenuPairing> {
    const [row] = await executor
      .insert(menuPairings)
      .values(values)
      .returning();
    return row;
  }

  static async update(
    configId: string,
    id: number,
    patch: UpdateMenuPairingPatch,
    executor: DbExecutor = db
  ): Promise<MenuPairing | null> {
    const [row] = await executor
      .update(menuPairings)
      .set(patch)
      .where(and(eq(menuPairings.configId, configId), eq(menuPairings.id, id)))
      .returning();
    return row ?? null;
  }

  static async delete(
    configId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuPairings)
      .where(and(eq(menuPairings.configId, configId), eq(menuPairings.id, id)))
      .returning({ id: menuPairings.id });
    return rows.length > 0;
  }

  static async reorder(
    configId: string,
    orderedIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (orderedIds.length === 0) return;

    await executor
      .update(menuPairings)
      .set({ sortOrder: buildSortOrderCase(menuPairings.id, orderedIds) })
      .where(
        and(
          eq(menuPairings.configId, configId),
          inArray(menuPairings.id, [...orderedIds])
        )
      );
  }
}
