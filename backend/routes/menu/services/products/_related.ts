import { Result } from "../../../../common/returns.ts";
import type { DbExecutor } from "../../../../lib/db.ts";
import type { MenuProductRelated } from "../../../../models/menu-product-related.ts";
import type { MenuProduct } from "../../../../models/menu-products.ts";
import {
  MenuProductRelatedRepository,
  type InsertMenuProductRelatedValues,
  type UpdateMenuProductRelatedEntry,
} from "../../../../repositories/menu-product-related.ts";
import { MenuProductRepository } from "../../../../repositories/menu-products.ts";
import type {
  CreateMenuProductInput,
  UpdateMenuProductItemInput,
} from "../../dtos/write/products.ts";
import { MenuProductErrors } from "../../errors/products.ts";

export class ProductRelated {
  static validateNoSelf(
    items: readonly UpdateMenuProductItemInput[]
  ): Result<void> {
    for (const item of items) {
      if (item.related !== undefined && item.related.includes(item.id)) {
        return Result.fail(
          MenuProductErrors.CannotRelateSelf,
          `product ${item.id} cannot relate to itself`
        );
      }
    }
    return Result.ok();
  }

  static async validateTargetsExist(
    configId: number,
    relatedIds: readonly number[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const uniqueIds = [...new Set(relatedIds)];
    if (uniqueIds.length === 0) return Result.ok();

    const allExist = await MenuProductRepository.exists(
      configId,
      uniqueIds,
      tx
    );
    if (!allExist) {
      return Result.fail(
        MenuProductErrors.RelatedProductNotFound,
        `one or more related products not found for configId=${configId}`
      );
    }
    return Result.ok();
  }

  static async insertForProducts(
    configId: number,
    createdProducts: readonly MenuProduct[],
    items: readonly CreateMenuProductInput[],
    tx: DbExecutor
  ): Promise<MenuProductRelated[]> {
    const values: InsertMenuProductRelatedValues[] = [];
    for (let i = 0; i < createdProducts.length; i++) {
      const productId = createdProducts[i].id;
      items[i].related.forEach((relatedProductId, sortOrder) => {
        values.push({
          configId,
          productId,
          relatedProductId,
          sortOrder,
        });
      });
    }

    return MenuProductRelatedRepository.insertMany(values, tx);
  }

  static async sync(
    configId: number,
    productId: number,
    nextRelatedIds: readonly number[] | undefined,
    tx: DbExecutor
  ): Promise<{ rows: MenuProductRelated[]; changed: boolean }> {
    const current = await MenuProductRelatedRepository.listByProduct(
      productId,
      tx
    );
    if (nextRelatedIds === undefined) {
      return { rows: current, changed: false };
    }

    const currentByTargetId = new Map(
      current.map((row) => [row.relatedProductId, row])
    );
    const nextSet = new Set(nextRelatedIds);
    const toDeleteIds = current
      .filter((row) => !nextSet.has(row.relatedProductId))
      .map((row) => row.relatedProductId);
    const toUpdate: UpdateMenuProductRelatedEntry[] = [];
    const toInsert: InsertMenuProductRelatedValues[] = [];

    nextRelatedIds.forEach((relatedProductId, sortOrder) => {
      const prev = currentByTargetId.get(relatedProductId);
      if (prev) {
        if (sortOrder !== prev.sortOrder) {
          toUpdate.push({ relatedProductId, patch: { sortOrder } });
        }
      } else {
        toInsert.push({
          configId,
          productId,
          relatedProductId,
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
      await MenuProductRelatedRepository.deleteMany(productId, toDeleteIds, tx);
    }
    if (toUpdate.length > 0) {
      await MenuProductRelatedRepository.updateMany(productId, toUpdate, tx);
    }
    if (toInsert.length > 0) {
      await MenuProductRelatedRepository.insertMany(toInsert, tx);
    }

    const rows = await MenuProductRelatedRepository.listByProduct(
      productId,
      tx
    );
    return { rows, changed: true };
  }
}
