import { and, asc, eq, inArray } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import {
  menuPairingItems,
  type MenuPairingItem,
} from "../models/menu-pairing-items.ts";
import {
  buildNextSortOrder,
  buildSortOrderCase,
  hasDefinedValues,
} from "./_helpers.ts";

export type InsertMenuPairingItemValues = typeof menuPairingItems.$inferInsert;

export type UpdateMenuPairingItemPatch = Partial<
  Pick<MenuPairingItem, "quantity" | "sortOrder">
>;
export type UpdateMenuPairingItemEntry = {
  productId: number;
  patch: UpdateMenuPairingItemPatch;
};

export class MenuPairingItemRepository {
  static async list(
    configId: number,
    executor: DbExecutor = db
  ): Promise<MenuPairingItem[]> {
    return executor
      .select()
      .from(menuPairingItems)
      .where(eq(menuPairingItems.configId, configId))
      .orderBy(
        asc(menuPairingItems.pairingId),
        asc(menuPairingItems.sortOrder),
        asc(menuPairingItems.id)
      );
  }

  static async listByPairing(
    pairingId: number,
    executor: DbExecutor = db
  ): Promise<MenuPairingItem[]> {
    return executor
      .select()
      .from(menuPairingItems)
      .where(eq(menuPairingItems.pairingId, pairingId))
      .orderBy(asc(menuPairingItems.sortOrder), asc(menuPairingItems.id));
  }

  static async listByProduct(
    productId: number,
    executor: DbExecutor = db
  ): Promise<MenuPairingItem[]> {
    return executor
      .select()
      .from(menuPairingItems)
      .where(eq(menuPairingItems.productId, productId))
      .orderBy(asc(menuPairingItems.pairingId), asc(menuPairingItems.id));
  }

  static async getById(
    pairingId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<MenuPairingItem | null> {
    const [row] = await executor
      .select()
      .from(menuPairingItems)
      .where(
        and(
          eq(menuPairingItems.pairingId, pairingId),
          eq(menuPairingItems.id, id)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async getByPairingAndProduct(
    pairingId: number,
    productId: number,
    executor: DbExecutor = db
  ): Promise<MenuPairingItem | null> {
    const [row] = await executor
      .select()
      .from(menuPairingItems)
      .where(
        and(
          eq(menuPairingItems.pairingId, pairingId),
          eq(menuPairingItems.productId, productId)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async insert(
    values: InsertMenuPairingItemValues,
    executor: DbExecutor = db
  ): Promise<MenuPairingItem> {
    const [row] = await executor
      .insert(menuPairingItems)
      .values(values)
      .returning();
    return row;
  }

  static async insertMany(
    values: readonly InsertMenuPairingItemValues[],
    executor: DbExecutor = db
  ): Promise<MenuPairingItem[]> {
    if (values.length === 0) return [];

    return executor
      .insert(menuPairingItems)
      .values([...values])
      .returning();
  }

  static async update(
    pairingId: number,
    productId: number,
    patch: UpdateMenuPairingItemPatch,
    executor: DbExecutor = db
  ): Promise<MenuPairingItem | null> {
    if (!hasDefinedValues(patch)) {
      return MenuPairingItemRepository.getByPairingAndProduct(
        pairingId,
        productId,
        executor
      );
    }

    const [row] = await executor
      .update(menuPairingItems)
      .set(patch)
      .where(
        and(
          eq(menuPairingItems.pairingId, pairingId),
          eq(menuPairingItems.productId, productId)
        )
      )
      .returning();
    return row ?? null;
  }

  static async updateMany(
    pairingId: number,
    entries: readonly UpdateMenuPairingItemEntry[],
    executor: DbExecutor = db
  ): Promise<MenuPairingItem[]> {
    if (entries.length === 0) return [];

    const updated: MenuPairingItem[] = [];
    for (const entry of entries) {
      const row = await MenuPairingItemRepository.update(
        pairingId,
        entry.productId,
        entry.patch,
        executor
      );
      if (row !== null) updated.push(row);
    }
    return updated;
  }

  static async delete(
    pairingId: number,
    productId: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuPairingItems)
      .where(
        and(
          eq(menuPairingItems.pairingId, pairingId),
          eq(menuPairingItems.productId, productId)
        )
      )
      .returning({ id: menuPairingItems.id });
    return rows.length > 0;
  }

  static async deleteMany(
    pairingId: number,
    productIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (productIds.length === 0) return 0;

    const rows = await executor
      .delete(menuPairingItems)
      .where(
        and(
          eq(menuPairingItems.pairingId, pairingId),
          inArray(menuPairingItems.productId, [...productIds])
        )
      )
      .returning({ id: menuPairingItems.id });
    return rows.length;
  }

  static async nextSortOrder(
    pairingId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({ next: buildNextSortOrder(menuPairingItems.sortOrder) })
      .from(menuPairingItems)
      .where(eq(menuPairingItems.pairingId, pairingId));
    return row?.next ?? 0;
  }

  static async reorder(
    pairingId: number,
    orderedProductIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    const uniqueProductIds = [...new Set(orderedProductIds)];
    if (uniqueProductIds.length === 0) return;

    await executor
      .update(menuPairingItems)
      .set({
        sortOrder: buildSortOrderCase(
          menuPairingItems.productId,
          uniqueProductIds
        ),
      })
      .where(
        and(
          eq(menuPairingItems.pairingId, pairingId),
          inArray(menuPairingItems.productId, uniqueProductIds)
        )
      );
  }
}
