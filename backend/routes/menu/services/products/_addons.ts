import { Result } from "../../../../common/returns.ts";
import type { DbExecutor } from "../../../../lib/db.ts";
import type { MenuProductAddon } from "../../../../models/menu-product-addons.ts";
import type { MenuProduct } from "../../../../models/menu-products.ts";
import { MenuAddonRepository } from "../../../../repositories/menu-addons.ts";
import {
  MenuProductAddonRepository,
  type InsertMenuProductAddonValues,
  type UpdateMenuProductAddonEntry,
  type UpdateMenuProductAddonPatch,
} from "../../../../repositories/menu-product-addons.ts";
import type {
  CreateMenuProductInput,
  MenuProductAddonInput,
} from "../../dtos/write/products.ts";
import { MenuProductErrors } from "../../errors/products.ts";

export class ProductAddons {
  static async validateOwnership(
    configId: number,
    addonIds: readonly number[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const uniqueIds = [...new Set(addonIds)];
    if (uniqueIds.length === 0) return Result.ok();

    if (uniqueIds.length === 1) {
      const row = await MenuAddonRepository.getById(configId, uniqueIds[0], tx);
      if (!row) {
        return Result.fail(
          MenuProductErrors.AddonNotFound,
          `addon ${uniqueIds[0]} not found for configId=${configId}`
        );
      }
      return Result.ok();
    }

    const addons = await MenuAddonRepository.list(configId, tx);
    const validIds = new Set(addons.map((row) => row.id));
    for (const id of uniqueIds) {
      if (!validIds.has(id)) {
        return Result.fail(
          MenuProductErrors.AddonNotFound,
          `addon ${id} not found for configId=${configId}`
        );
      }
    }
    return Result.ok();
  }

  static async insertForProducts(
    configId: number,
    createdProducts: readonly MenuProduct[],
    items: readonly CreateMenuProductInput[],
    tx: DbExecutor
  ): Promise<MenuProductAddon[]> {
    const values: InsertMenuProductAddonValues[] = [];
    for (let i = 0; i < createdProducts.length; i++) {
      const productId = createdProducts[i].id;
      items[i].addons.forEach((addon, sortOrder) => {
        values.push({
          configId,
          productId,
          addonId: addon.addonId,
          isBaristaWay: addon.isBaristaWay,
          sortOrder,
        });
      });
    }

    return MenuProductAddonRepository.insertMany(values, tx);
  }

  static async sync(
    configId: number,
    productId: number,
    nextAddons: readonly MenuProductAddonInput[] | undefined,
    tx: DbExecutor
  ): Promise<{ rows: MenuProductAddon[]; changed: boolean }> {
    const current = await MenuProductAddonRepository.listByProduct(
      productId,
      tx
    );
    if (nextAddons === undefined) {
      return { rows: current, changed: false };
    }

    const currentByAddonId = new Map(current.map((row) => [row.addonId, row]));
    const nextIds = new Set(nextAddons.map((item) => item.addonId));
    const toDeleteIds = current
      .filter((row) => !nextIds.has(row.addonId))
      .map((row) => row.addonId);
    const toUpdate: UpdateMenuProductAddonEntry[] = [];
    const toInsert: InsertMenuProductAddonValues[] = [];

    nextAddons.forEach((item, sortOrder) => {
      const prev = currentByAddonId.get(item.addonId);
      if (prev) {
        const patch: UpdateMenuProductAddonPatch = {};
        if (item.isBaristaWay !== prev.isBaristaWay) {
          patch.isBaristaWay = item.isBaristaWay;
        }
        if (sortOrder !== prev.sortOrder) patch.sortOrder = sortOrder;
        if (Object.keys(patch).length > 0) {
          toUpdate.push({ addonId: item.addonId, patch });
        }
      } else {
        toInsert.push({
          configId,
          productId,
          addonId: item.addonId,
          isBaristaWay: item.isBaristaWay,
          sortOrder,
        });
      }
    });

    if (
      toDeleteIds.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    if (toDeleteIds.length > 0) {
      await MenuProductAddonRepository.deleteMany(productId, toDeleteIds, tx);
    }
    if (toUpdate.length > 0) {
      await MenuProductAddonRepository.updateMany(productId, toUpdate, tx);
    }
    if (toInsert.length > 0) {
      await MenuProductAddonRepository.insertMany(toInsert, tx);
    }

    const rows = await MenuProductAddonRepository.listByProduct(productId, tx);
    return { rows, changed: true };
  }
}
