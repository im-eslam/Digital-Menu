import { and, asc, eq, getTableColumns, inArray } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import {
  menuProductAddons,
  type MenuProductAddon,
} from "../models/menu-product-addons.ts";
import { menuProducts } from "../models/menu-products.ts";
import {
  buildNextSortOrder,
  buildSortOrderCase,
  eqOrNull,
  hasDefinedValues,
} from "./_helpers.ts";

export type InsertMenuProductAddonValues =
  typeof menuProductAddons.$inferInsert;

export type UpdateMenuProductAddonPatch = Partial<
  Pick<MenuProductAddon, "isBaristaWay" | "sortOrder">
>;
export type UpdateMenuProductAddonEntry = {
  addonId: number;
  patch: UpdateMenuProductAddonPatch;
};

export class MenuProductAddonRepository {
  static async list(
    configId: number,
    executor: DbExecutor = db
  ): Promise<MenuProductAddon[]> {
    return executor
      .select()
      .from(menuProductAddons)
      .where(eq(menuProductAddons.configId, configId))
      .orderBy(
        asc(menuProductAddons.productId),
        asc(menuProductAddons.sortOrder),
        asc(menuProductAddons.id)
      );
  }

  static async listByCategory(
    configId: number,
    categoryId: number | null,
    executor: DbExecutor = db
  ): Promise<MenuProductAddon[]> {
    return executor
      .select(getTableColumns(menuProductAddons))
      .from(menuProductAddons)
      .innerJoin(menuProducts, eq(menuProductAddons.productId, menuProducts.id))
      .where(
        and(
          eq(menuProducts.configId, configId),
          eqOrNull(menuProducts.categoryId, categoryId)
        )
      )
      .orderBy(
        asc(menuProductAddons.productId),
        asc(menuProductAddons.sortOrder),
        asc(menuProductAddons.id)
      );
  }

  static async listByProduct(
    productId: number,
    executor: DbExecutor = db
  ): Promise<MenuProductAddon[]> {
    return executor
      .select()
      .from(menuProductAddons)
      .where(eq(menuProductAddons.productId, productId))
      .orderBy(asc(menuProductAddons.sortOrder), asc(menuProductAddons.id));
  }

  static async listByAddon(
    addonId: number,
    executor: DbExecutor = db
  ): Promise<MenuProductAddon[]> {
    return executor
      .select()
      .from(menuProductAddons)
      .where(eq(menuProductAddons.addonId, addonId))
      .orderBy(asc(menuProductAddons.productId), asc(menuProductAddons.id));
  }

  static async getById(
    productId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<MenuProductAddon | null> {
    const [row] = await executor
      .select()
      .from(menuProductAddons)
      .where(
        and(
          eq(menuProductAddons.productId, productId),
          eq(menuProductAddons.id, id)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async getByProductAndAddon(
    productId: number,
    addonId: number,
    executor: DbExecutor = db
  ): Promise<MenuProductAddon | null> {
    const [row] = await executor
      .select()
      .from(menuProductAddons)
      .where(
        and(
          eq(menuProductAddons.productId, productId),
          eq(menuProductAddons.addonId, addonId)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async insert(
    values: InsertMenuProductAddonValues,
    executor: DbExecutor = db
  ): Promise<MenuProductAddon> {
    const [row] = await executor
      .insert(menuProductAddons)
      .values(values)
      .returning();
    return row;
  }

  static async insertMany(
    values: readonly InsertMenuProductAddonValues[],
    executor: DbExecutor = db
  ): Promise<MenuProductAddon[]> {
    if (values.length === 0) return [];

    return executor
      .insert(menuProductAddons)
      .values([...values])
      .returning();
  }

  static async update(
    productId: number,
    addonId: number,
    patch: UpdateMenuProductAddonPatch,
    executor: DbExecutor = db
  ): Promise<MenuProductAddon | null> {
    if (!hasDefinedValues(patch)) {
      return MenuProductAddonRepository.getByProductAndAddon(
        productId,
        addonId,
        executor
      );
    }

    const [row] = await executor
      .update(menuProductAddons)
      .set(patch)
      .where(
        and(
          eq(menuProductAddons.productId, productId),
          eq(menuProductAddons.addonId, addonId)
        )
      )
      .returning();
    return row ?? null;
  }

  static async updateMany(
    productId: number,
    entries: readonly UpdateMenuProductAddonEntry[],
    executor: DbExecutor = db
  ): Promise<MenuProductAddon[]> {
    if (entries.length === 0) return [];

    const updated: MenuProductAddon[] = [];
    for (const entry of entries) {
      const row = await MenuProductAddonRepository.update(
        productId,
        entry.addonId,
        entry.patch,
        executor
      );
      if (row !== null) updated.push(row);
    }
    return updated;
  }

  static async delete(
    productId: number,
    addonId: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(menuProductAddons)
      .where(
        and(
          eq(menuProductAddons.productId, productId),
          eq(menuProductAddons.addonId, addonId)
        )
      )
      .returning({ id: menuProductAddons.id });
    return rows.length > 0;
  }

  static async deleteMany(
    productId: number,
    addonIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (addonIds.length === 0) return 0;

    const rows = await executor
      .delete(menuProductAddons)
      .where(
        and(
          eq(menuProductAddons.productId, productId),
          inArray(menuProductAddons.addonId, [...addonIds])
        )
      )
      .returning({ id: menuProductAddons.id });
    return rows.length;
  }

  static async nextSortOrder(
    productId: number,
    executor: DbExecutor = db
  ): Promise<number> {
    const [row] = await executor
      .select({ next: buildNextSortOrder(menuProductAddons.sortOrder) })
      .from(menuProductAddons)
      .where(eq(menuProductAddons.productId, productId));
    return row?.next ?? 0;
  }

  static async reorder(
    productId: number,
    orderedAddonIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<void> {
    const uniqueAddonIds = [...new Set(orderedAddonIds)];
    if (uniqueAddonIds.length === 0) return;

    await executor
      .update(menuProductAddons)
      .set({
        sortOrder: buildSortOrderCase(
          menuProductAddons.addonId,
          uniqueAddonIds
        ),
      })
      .where(
        and(
          eq(menuProductAddons.productId, productId),
          inArray(menuProductAddons.addonId, uniqueAddonIds)
        )
      );
  }
}
