import { Result } from "../../../common/returns.ts";
import { db } from "../../../lib/db.ts";
import { MenuConfigRepository } from "../../../repositories/menu-config.ts";
import { MenuProductRepository } from "../../../repositories/menu-products.ts";
import { MenuSignatureRepository } from "../../../repositories/menu-signatures.ts";
import type { DeletedCountDto } from "../dtos/read/_helpers.ts";
import {
  toMenuSignature,
  type MenuSignatureDto,
} from "../dtos/read/signatures.ts";
import type {
  AddManyMenuSignaturesInput,
  AddMenuSignatureInput,
  DeleteMenuSignaturesInput,
  ReorderMenuSignaturesInput,
} from "../dtos/write/signatures.ts";
import { MenuSignatureErrors } from "../errors/signatures.ts";

function isExactIdPermutation(
  submittedIds: readonly number[],
  existingIds: readonly number[]
): boolean {
  if (submittedIds.length !== existingIds.length) {
    return false;
  }

  const existing = new Set(existingIds);
  if (existing.size !== existingIds.length) {
    return false;
  }

  const seen = new Set<number>();
  for (const id of submittedIds) {
    if (!existing.has(id) || seen.has(id)) {
      return false;
    }
    seen.add(id);
  }

  return true;
}

export class MenuSignatureService {
  static async list(clientId: string): Promise<Result<MenuSignatureDto[]>> {
    const [hasConfig, rows] = await Promise.all([
      MenuConfigRepository.exists(clientId),
      MenuSignatureRepository.listByConfig(clientId),
    ]);
    if (!hasConfig) {
      return Result.fail(
        MenuSignatureErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    return Result.ok(rows.map(toMenuSignature));
  }

  static async create(
    clientId: string,
    input: AddMenuSignatureInput
  ): Promise<Result<MenuSignatureDto>> {
    const batch = await MenuSignatureService.createMany(clientId, {
      productIds: [input.productId],
    });
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async createMany(
    clientId: string,
    input: AddManyMenuSignaturesInput
  ): Promise<Result<MenuSignatureDto[]>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuSignatureErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const productsExist = await MenuProductRepository.existByIds(
        clientId,
        input.productIds,
        tx
      );
      if (!productsExist) {
        return Result.fail(
          MenuSignatureErrors.ProductNotFound,
          `signature product not found for clientId=${clientId}`
        );
      }

      const existing = await MenuSignatureRepository.listByConfig(clientId, tx);
      const existingProductIds = new Set(existing.map((row) => row.productId));
      for (const productId of input.productIds) {
        if (existingProductIds.has(productId)) {
          return Result.fail(
            MenuSignatureErrors.SignatureAlreadyExists,
            `product ${productId} is already a signature for clientId=${clientId}`
          );
        }
      }

      const baseSortOrder = await MenuSignatureRepository.nextSortOrder(
        clientId,
        tx
      );
      const created = await MenuSignatureRepository.insertMany(
        input.productIds.map((productId, index) => ({
          configId: clientId,
          productId,
          sortOrder: baseSortOrder + index,
        })),
        tx
      );
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok(created.map(toMenuSignature));
    });
  }

  static async delete(
    clientId: string,
    productId: number
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const deleted = await MenuSignatureRepository.delete(
        clientId,
        productId,
        tx
      );
      if (!deleted) {
        return Result.fail(
          MenuSignatureErrors.SignatureNotFound,
          `signature product ${productId} not found for clientId=${clientId}`
        );
      }
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok();
    });
  }

  static async deleteMany(
    clientId: string,
    input: DeleteMenuSignaturesInput
  ): Promise<Result<DeletedCountDto>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuSignatureErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const deleted = await MenuSignatureRepository.deleteMany(
        clientId,
        input.productIds,
        tx
      );
      if (deleted > 0) {
        await MenuConfigRepository.touch(clientId, tx);
      }

      return Result.ok({ deleted });
    });
  }

  static async reorder(
    clientId: string,
    input: ReorderMenuSignaturesInput
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuSignatureErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const rows = await MenuSignatureRepository.listByConfig(clientId, tx);
      const existingProductIds = rows.map((row) => row.productId);
      if (!isExactIdPermutation(input.productIds, existingProductIds)) {
        return Result.fail(
          MenuSignatureErrors.InvalidIds,
          `invalid signature reorder productIds for clientId=${clientId}`
        );
      }

      const alreadyOrdered = rows.every(
        (row, index) =>
          row.productId === input.productIds[index] && row.sortOrder === index
      );
      if (alreadyOrdered) {
        return Result.ok();
      }

      await MenuSignatureRepository.reorder(clientId, input.productIds, tx);
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok();
    });
  }
}
