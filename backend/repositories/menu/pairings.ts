import { and, asc, eq, inArray } from "drizzle-orm";
import { db, type DbExecutor } from "../../lib/db.ts";
import { menuPairings, type MenuPairing } from "../../models/menu/pairings.ts";
import {
  buildNextSortOrder,
  buildSortOrderCase,
  hasDefinedValues,
} from "../_helpers.ts";

export type InsertMenuPairingValues = {
  configId: string;
  price: number;
  discount?: number;
  sortOrder?: number;
};

export type UpdateMenuPairingPatch = Partial<
  Pick<MenuPairing, "price" | "discount" | "sortOrder">
>;
export type UpdateMenuPairingEntry = {
  id: number;
  patch: UpdateMenuPairingPatch;
};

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

  static async insertMany(
    values: readonly InsertMenuPairingValues[],
    executor: DbExecutor = db
  ): Promise<MenuPairing[]> {
    if (values.length === 0) return [];

    return executor
      .insert(menuPairings)
      .values([...values])
      .returning();
  }

  static async update(
    configId: string,
    id: number,
    patch: UpdateMenuPairingPatch,
    executor: DbExecutor = db
  ): Promise<MenuPairing | null> {
    if (!hasDefinedValues(patch)) {
      return MenuPairingRepository.getById(configId, id, executor);
    }

    const [row] = await executor
      .update(menuPairings)
      .set(patch)
      .where(and(eq(menuPairings.configId, configId), eq(menuPairings.id, id)))
      .returning();
    return row ?? null;
  }

  static async updateMany(
    configId: string,
    entries: readonly UpdateMenuPairingEntry[],
    executor: DbExecutor = db
  ): Promise<MenuPairing[]> {
    if (entries.length === 0) return [];

    const updated: MenuPairing[] = [];
    for (const entry of entries) {
      const row = await MenuPairingRepository.update(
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

  static async deleteMany(
    configId: string,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (ids.length === 0) return 0;

    const rows = await executor
      .delete(menuPairings)
      .where(
        and(
          eq(menuPairings.configId, configId),
          inArray(menuPairings.id, [...ids])
        )
      )
      .returning({ id: menuPairings.id });
    return rows.length;
  }

  static async nextSortOrder(
    configId: string,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({ next: buildNextSortOrder(menuPairings.sortOrder) })
      .from(menuPairings)
      .where(eq(menuPairings.configId, configId));
    return row?.next ?? 0;
  }

  static async reorder(
    configId: string,
    orderedIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    const uniqueIds = [...new Set(orderedIds)];
    if (uniqueIds.length === 0) return;

    await executor
      .update(menuPairings)
      .set({ sortOrder: buildSortOrderCase(menuPairings.id, uniqueIds) })
      .where(
        and(
          eq(menuPairings.configId, configId),
          inArray(menuPairings.id, uniqueIds)
        )
      );
  }
}
