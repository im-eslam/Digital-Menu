import { fail, ok, type Result } from "../../../common/result.ts";
import { db } from "../../../lib/db.ts";
import type {
  AddSignatureInput,
  ReorderProductIdsInput,
} from "../dtos/menu-write-dto.ts";
import { MenuErrors } from "../errors.ts";
import { isExactIdPermutation, isUniqueViolation } from "./helpers.ts";
import { MenuRepository, type SignatureRow } from "./repository.ts";

export class MenuSignatureService {
  static async listSignatures(clientId: string): Promise<Result<number[]>> {
    const [hasConfig, productIds] = await Promise.all([
      MenuRepository.configExists(clientId),
      MenuRepository.listSignatureProductIds(clientId),
    ]);
    if (!hasConfig) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientId}`
      );
    }

    return ok(productIds);
  }

  static async addSignature(
    clientId: string,
    input: AddSignatureInput
  ): Promise<Result<{ productId: number; sortOrder: number }>> {
    try {
      return await db.transaction(async (tx) => {
        const product = await MenuRepository.findProduct(
          clientId,
          input.productId,
          tx
        );
        if (!product) {
          return fail(
            MenuErrors.ProductNotFound,
            `product ${input.productId} not found for client ${clientId}`
          );
        }

        if (
          await MenuRepository.isProductSignature(clientId, input.productId, tx)
        ) {
          return fail(
            MenuErrors.SignatureAlreadyExists,
            `product ${input.productId} is already a signature for client ${clientId}`
          );
        }

        const sortOrder = await MenuRepository.nextSignatureSortOrder(
          clientId,
          tx
        );
        const created = await MenuRepository.insertSignature(
          {
            clientId,
            productId: input.productId,
            sortOrder,
          },
          tx
        );
        await MenuRepository.touchConfig(clientId, tx);

        return ok(MenuSignatureService.toSignatureDto(created));
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return fail(
          MenuErrors.SignatureAlreadyExists,
          `product ${input.productId} is already a signature for client ${clientId}`
        );
      }
      throw error;
    }
  }

  static async removeSignature(
    clientId: string,
    productId: number
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      if (!(await MenuRepository.configExists(clientId, tx))) {
        return fail(
          MenuErrors.MenuNotFound,
          `menu config not found for client ${clientId}`
        );
      }

      const deleted = await MenuRepository.deleteSignature(
        clientId,
        productId,
        tx
      );
      if (deleted === 0) {
        return fail(
          MenuErrors.SignatureNotFound,
          `signature product ${productId} not found for client ${clientId}`
        );
      }

      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  static async reorderSignatures(
    clientId: string,
    input: ReorderProductIdsInput
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      if (!(await MenuRepository.configExists(clientId, tx))) {
        return fail(
          MenuErrors.MenuNotFound,
          `menu config not found for client ${clientId}`
        );
      }

      const existingIds = await MenuRepository.listSignatureProductIds(
        clientId,
        tx
      );
      if (!isExactIdPermutation(input.productIds, existingIds)) {
        return fail(
          MenuErrors.InvalidIds,
          `invalid signature reorder ids for client ${clientId}`
        );
      }

      await MenuRepository.reorderSignatures(clientId, input.productIds, tx);
      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  private static toSignatureDto(row: SignatureRow): {
    productId: number;
    sortOrder: number;
  } {
    return {
      productId: row.productId,
      sortOrder: row.sortOrder,
    };
  }
}
