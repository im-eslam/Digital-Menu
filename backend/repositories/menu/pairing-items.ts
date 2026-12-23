import {
  and,
  asc,
  count,
  eq,
  getTableColumns,
  inArray,
  sql,
} from "drizzle-orm";
import { db, type DbExecutor } from "../../lib/db.ts";
import {
  menuPairingItems,
  type MenuPairingItem,
} from "../../models/menu/pairing-items.ts";
import { menuPairings } from "../../models/menu/pairings.ts";
import { buildSortOrderCase } from "./_helpers.ts";

export type InsertMenuPairingItemValues = {
  pairingId: number;
  productId: number;
  quantity?: number;
  sortOrder?: number;
};

export type UpdateMenuPairingItemPatch = Partial<
  Pick<MenuPairingItem, "quantity" | "sortOrder">
>;

export class MenuPairingItemRepository {
  static async listByConfig(
    configId: string,
    executor: DbExecutor = db
  ): Promise<MenuPairingItem[]> {
    return executor
      .select(getTableColumns(menuPairingItems))
      .from(menuPairingItems)
      .innerJoin(menuPairings, eq(menuPairingItems.pairingId, menuPairings.id))
      .where(eq(menuPairings.configId, configId))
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

  static async listProductIds(
    pairingId: number,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ productId: menuPairingItems.productId })
      .from(menuPairingItems)
      .where(eq(menuPairingItems.pairingId, pairingId))
      .orderBy(asc(menuPairingItems.sortOrder), asc(menuPairingItems.id));
    return rows.map((row) => row.productId);
  }

  static async getByPair(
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

  static async countByProduct(
    configId: string,
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({ total: count() })
      .from(menuPairingItems)
      .innerJoin(menuPairings, eq(menuPairingItems.pairingId, menuPairings.id))
      .where(
        and(
          eq(menuPairings.configId, configId),
          eq(menuPairingItems.productId, productId)
        )
      );
    return row?.total ?? 0;
  }

  static async nextSortOrder(
    pairingId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({
        next: sql<number>`coalesce(max(${menuPairingItems.sortOrder}) + 1, 0)`,
      })
      .from(menuPairingItems)
      .where(eq(menuPairingItems.pairingId, pairingId));
    return row?.next ?? 0;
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

  static async reorder(
    pairingId: number,
    orderedProductIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (orderedProductIds.length === 0) return;

    await executor
      .update(menuPairingItems)
      .set({
        sortOrder: buildSortOrderCase(
          menuPairingItems.productId,
          orderedProductIds
        ),
      })
      .where(
        and(
          eq(menuPairingItems.pairingId, pairingId),
          inArray(menuPairingItems.productId, [...orderedProductIds])
        )
      );
  }
}
