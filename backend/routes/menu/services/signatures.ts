import { Result } from "../../../common/returns.ts";
import { db } from "../../../lib/db.ts";
import { MenuConfigRepository } from "../../../repositories/menu-config.ts";
import { MenuProductRepository } from "../../../repositories/menu-products.ts";
import { MenuSignatureRepository } from "../../../repositories/menu-signatures.ts";
import {
  toMenuSignature,
  type MenuSignatureDto,
} from "../dtos/read/signatures.ts";
import type {
  AddManyMenuSignaturesInput,
  AddMenuSignatureInput,
  ReorderMenuSignaturesInput,
} from "../dtos/write/signatures.ts";
import { MenuSignatureErrors } from "../errors/signatures.ts";

export class MenuSignatureService {
  static async list(configId: number): Promise<Result<MenuSignatureDto[]>> {
    const rows = await MenuSignatureRepository.list(configId);
    return Result.ok(rows.map(toMenuSignature));
  }

  static async create(
    configId: number,
    input: AddMenuSignatureInput
  ): Promise<Result<MenuSignatureDto>> {
    const batch = await MenuSignatureService.createMany(configId, {
      productIds: [input.productId],
    });
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async createMany(
    configId: number,
    input: AddManyMenuSignaturesInput
  ): Promise<Result<MenuSignatureDto[]>> {
    return db.transaction(async (tx) => {
      const productsExist =
        input.productIds.length === 1
          ? await MenuProductRepository.exists(
              configId,
              input.productIds[0],
              tx
            )
          : await MenuProductRepository.exists(configId, input.productIds, tx);
      if (!productsExist) {
        return Result.fail(
          MenuSignatureErrors.ProductNotFound,
          `signature product not found for configId=${configId}`
        );
      }

      if (input.productIds.length === 1) {
        const alreadyExists = await MenuSignatureRepository.exists(
          configId,
          input.productIds[0],
          tx
        );
        if (alreadyExists) {
          return Result.fail(
            MenuSignatureErrors.SignatureAlreadyExists,
            `product ${input.productIds[0]} is already a signature for configId=${configId}`
          );
        }
      } else {
        const existing = await MenuSignatureRepository.list(configId, tx);
        const existingProductIds = new Set(
          existing.map((row) => row.productId)
        );
        for (const productId of input.productIds) {
          if (existingProductIds.has(productId)) {
            return Result.fail(
              MenuSignatureErrors.SignatureAlreadyExists,
              `product ${productId} is already a signature for configId=${configId}`
            );
          }
        }
      }

      const baseSortOrder = await MenuSignatureRepository.nextSortOrder(
        configId,
        tx
      );
      const created = await MenuSignatureRepository.insertMany(
        input.productIds.map((productId, index) => ({
          configId,
          productId,
          sortOrder: baseSortOrder + index,
        })),
        tx
      );
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok(created.map(toMenuSignature));
    });
  }

  static async delete(
    configId: number,
    productId: number
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const deleted = await MenuSignatureRepository.delete(
        configId,
        productId,
        tx
      );
      if (!deleted) {
        return Result.fail(
          MenuSignatureErrors.SignatureNotFound,
          `signature product ${productId} not found for configId=${configId}`
        );
      }
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok();
    });
  }

  static async deleteMany(
    configId: number,
    productIds: readonly number[]
  ): Promise<Result<{ deleted: number }>> {
    return db.transaction(async (tx) => {
      const deleted = await MenuSignatureRepository.deleteMany(
        configId,
        productIds,
        tx
      );
      if (deleted > 0) {
        await MenuConfigRepository.touch(configId, tx);
      }

      return Result.ok({ deleted });
    });
  }

  static async reorder(
    configId: number,
    input: ReorderMenuSignaturesInput
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const rows = await MenuSignatureRepository.list(configId, tx);
      const existingIds = new Set(rows.map((row) => row.productId));
      const uniqueSubmitted = new Set(input.productIds);
      if (
        input.productIds.length !== existingIds.size ||
        uniqueSubmitted.size !== existingIds.size ||
        !input.productIds.every((id) => existingIds.has(id))
      ) {
        return Result.fail(
          MenuSignatureErrors.InvalidIds,
          `invalid signature reorder productIds for configId=${configId}`
        );
      }

      const alreadyOrdered = rows.every(
        (row, index) =>
          row.productId === input.productIds[index] && row.sortOrder === index
      );
      if (alreadyOrdered) {
        return Result.ok();
      }

      await MenuSignatureRepository.reorder(configId, input.productIds, tx);
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok();
    });
  }
}
