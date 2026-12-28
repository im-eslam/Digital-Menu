import { and, asc, eq, inArray } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import {
  menuSignatures,
  type MenuSignature,
} from "../models/menu-signatures.ts";
import { buildNextSortOrder, buildSortOrderCase } from "./_helpers.ts";

export type InsertMenuSignatureValues = typeof menuSignatures.$inferInsert;

export class MenuSignatureRepository {
  static async list(
    configId: number,
    executor: DbExecutor = db
  ): Promise<MenuSignature[]> {
    return executor
      .select()
      .from(menuSignatures)
      .where(eq(menuSignatures.configId, configId))
      .orderBy(asc(menuSignatures.sortOrder), asc(menuSignatures.id));
  }

  static async getById(
    configId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<MenuSignature | null> {
    const [row] = await executor
      .select()
      .from(menuSignatures)
      .where(
        and(eq(menuSignatures.configId, configId), eq(menuSignatures.id, id))
      )
      .limit(1);
    return row ?? null;
  }

  static async getByProduct(
    configId: number,
    productId: number,
    executor: DbExecutor = db
  ): Promise<MenuSignature | null> {
    const [row] = await executor
      .select()
      .from(menuSignatures)
      .where(
        and(
          eq(menuSignatures.configId, configId),
          eq(menuSignatures.productId, productId)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async exists(
    configId: number,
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

  static async insertMany(
    values: readonly InsertMenuSignatureValues[],
    executor: DbExecutor = db
  ): Promise<MenuSignature[]> {
    if (values.length === 0) return [];

    return executor
      .insert(menuSignatures)
      .values([...values])
      .returning();
  }

  static async delete(
    configId: number,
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

  static async deleteMany(
    configId: number,
    productIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (productIds.length === 0) return 0;

    const rows = await executor
      .delete(menuSignatures)
      .where(
        and(
          eq(menuSignatures.configId, configId),
          inArray(menuSignatures.productId, [...productIds])
        )
      )
      .returning({ id: menuSignatures.id });
    return rows.length;
  }

  static async nextSortOrder(
    configId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({ next: buildNextSortOrder(menuSignatures.sortOrder) })
      .from(menuSignatures)
      .where(eq(menuSignatures.configId, configId));
    return row?.next ?? 0;
  }

  static async reorder(
    configId: number,
    orderedProductIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    const uniqueProductIds = [...new Set(orderedProductIds)];
    if (uniqueProductIds.length === 0) return;

    await executor
      .update(menuSignatures)
      .set({
        sortOrder: buildSortOrderCase(
          menuSignatures.productId,
          uniqueProductIds
        ),
      })
      .where(
        and(
          eq(menuSignatures.configId, configId),
          inArray(menuSignatures.productId, uniqueProductIds)
        )
      );
  }
}
