import { Result } from "../../../../common/returns.ts";
import type { DbExecutor } from "../../../../lib/db.ts";
import type { MenuProductPrice } from "../../../../models/menu-product-prices.ts";
import type { MenuProduct } from "../../../../models/menu-products.ts";
import {
  MenuProductPriceRepository,
  type InsertMenuProductPriceValues,
  type UpdateMenuProductPriceEntry,
  type UpdateMenuProductPricePatch,
} from "../../../../repositories/menu-product-prices.ts";
import type {
  CreateMenuProductInput,
  SyncMenuProductPriceInput,
  UpdateMenuProductItemInput,
} from "../../dtos/write/products.ts";
import { MenuProductErrors } from "../../errors/products.ts";

export class ProductPrices {
  static async validateIdsExist(
    configId: number,
    items: readonly UpdateMenuProductItemInput[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const itemsWithPriceIds = items.filter((item) =>
      item.prices?.some((price) => price.id !== undefined)
    );
    if (itemsWithPriceIds.length === 0) return Result.ok();

    const rows =
      itemsWithPriceIds.length === 1
        ? await MenuProductPriceRepository.listByProduct(
            itemsWithPriceIds[0].id,
            tx
          )
        : await MenuProductPriceRepository.list(configId, tx);

    const ownerByPriceId = new Map(rows.map((row) => [row.id, row.productId]));

    for (const item of itemsWithPriceIds) {
      for (const price of item.prices ?? []) {
        if (
          price.id !== undefined &&
          ownerByPriceId.get(price.id) !== item.id
        ) {
          return Result.fail(
            MenuProductErrors.PriceNotFound,
            `price ${price.id} not found for productId=${item.id}`
          );
        }
      }
    }

    return Result.ok();
  }

  static async insertForProducts(
    configId: number,
    createdProducts: readonly MenuProduct[],
    items: readonly CreateMenuProductInput[],
    tx: DbExecutor
  ): Promise<MenuProductPrice[]> {
    const values: InsertMenuProductPriceValues[] = [];
    for (let i = 0; i < createdProducts.length; i++) {
      const productId = createdProducts[i].id;
      items[i].prices.forEach((price, sortOrder) => {
        values.push({
          configId,
          productId,
          nameEn: price.nameEn,
          nameAr: price.nameAr,
          price: price.price,
          discount: price.discount,
          sortOrder,
        });
      });
    }

    return MenuProductPriceRepository.insertMany(values, tx);
  }

  static async sync(
    configId: number,
    productId: number,
    nextPrices: readonly SyncMenuProductPriceInput[] | undefined,
    tx: DbExecutor
  ): Promise<{ rows: MenuProductPrice[]; changed: boolean }> {
    const current = await MenuProductPriceRepository.listByProduct(
      productId,
      tx
    );
    if (nextPrices === undefined) {
      return { rows: current, changed: false };
    }

    const currentById = new Map(current.map((row) => [row.id, row]));
    const keptIds = new Set(
      nextPrices
        .map((item) => item.id)
        .filter((id): id is number => id !== undefined)
    );
    const toDeleteIds = current
      .filter((row) => !keptIds.has(row.id))
      .map((row) => row.id);
    const toUpdate: UpdateMenuProductPriceEntry[] = [];
    const toInsert: InsertMenuProductPriceValues[] = [];

    nextPrices.forEach((item, sortOrder) => {
      if (item.id !== undefined) {
        const prev = currentById.get(item.id)!;
        const patch: UpdateMenuProductPricePatch = {};
        if (item.nameEn !== prev.nameEn) patch.nameEn = item.nameEn;
        if (item.nameAr !== prev.nameAr) patch.nameAr = item.nameAr;
        if (item.price !== prev.price) patch.price = item.price;
        if (item.discount !== prev.discount) patch.discount = item.discount;
        if (sortOrder !== prev.sortOrder) patch.sortOrder = sortOrder;
        if (Object.keys(patch).length > 0) {
          toUpdate.push({ id: item.id, patch });
        }
      } else {
        toInsert.push({
          configId,
          productId,
          nameEn: item.nameEn,
          nameAr: item.nameAr,
          price: item.price,
          discount: item.discount,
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
      await MenuProductPriceRepository.deleteMany(productId, toDeleteIds, tx);
    }
    if (toUpdate.length > 0) {
      await MenuProductPriceRepository.updateMany(productId, toUpdate, tx);
    }
    if (toInsert.length > 0) {
      await MenuProductPriceRepository.insertMany(toInsert, tx);
    }

    const rows = await MenuProductPriceRepository.listByProduct(productId, tx);
    return { rows, changed: true };
  }
}
