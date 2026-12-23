import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, type DbExecutor } from "../../lib/db.ts";
import {
  menuSignatures,
  type MenuSignature,
} from "../../models/menu/signatures.ts";
import { buildSortOrderCase } from "./_helpers.ts";

export type InsertMenuSignatureValues = {
  configId: string;
  productId: number;
  sortOrder?: number;
};

export class MenuSignatureRepository {
  static async listByConfig(
    configId: string,
    executor: DbExecutor = db
  ): Promise<MenuSignature[]> {
    return executor
      .select()
      .from(menuSignatures)
      .where(eq(menuSignatures.configId, configId))
      .orderBy(asc(menuSignatures.sortOrder), asc(menuSignatures.id));
  }

  static async listProductIds(
    configId: string,
    executor: DbExecutor = db
  ): Promise<number[]> {
    const rows = await executor
      .select({ productId: menuSignatures.productId })
      .from(menuSignatures)
      .where(eq(menuSignatures.configId, configId))
      .orderBy(asc(menuSignatures.sortOrder), asc(menuSignatures.id));
    return rows.map((row) => row.productId);
  }

  static async exists(
    configId: string,
    productId: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const [row] = await executor
      .select({ id: menuSignatures.id })
      .from(menuSignatures)
      .where(
        and(
          eq(menuSignatures.configId, configId),
          eq(menuSignatures.productId, productId)
        )
      )
      .limit(1);
    return row !== undefined;
  }

  static async nextSortOrder(
    configId: string,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({
        next: sql<number>`coalesce(max(${menuSignatures.sortOrder}) + 1, 0)`,
      })
      .from(menuSignatures)
      .where(eq(menuSignatures.configId, configId));
    return row?.next ?? 0;
  }

  static async insert(
    values: InsertMenuSignatureValues,
    executor: DbExecutor = db
  ): Promise<MenuSignature> {
    const [row] = await executor
      .insert(menuSignatures)
      .values(values)
      .returning();
    return row;
  }

  static async delete(
    configId: string,
    productId: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuSignatures)
      .where(
        and(
          eq(menuSignatures.configId, configId),
          eq(menuSignatures.productId, productId)
        )
      )
      .returning({ id: menuSignatures.id });
    return rows.length > 0;
  }

  static async reorder(
    configId: string,
    orderedProductIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    if (orderedProductIds.length === 0) return;

    await executor
      .update(menuSignatures)
      .set({
        sortOrder: buildSortOrderCase(
          menuSignatures.productId,
          orderedProductIds
        ),
      })
      .where(
        and(
          eq(menuSignatures.configId, configId),
          inArray(menuSignatures.productId, [...orderedProductIds])
        )
      );
  }
}
