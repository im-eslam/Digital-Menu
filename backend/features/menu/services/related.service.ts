import { fail, ok, type Result } from "../../../common/result.ts";
import { db } from "../../../lib/db.ts";
import type {
  LinkRelatedProductInput,
  ReorderRelatedProductsInput,
} from "../dtos/menu-write-dto.ts";
import { MenuErrors } from "../errors.ts";
import { isExactIdPermutation, isUniqueViolation } from "./helpers.ts";
import { MenuRepository, type ProductRelatedRow } from "./repository.ts";

export class MenuRelatedService {
  static async linkRelatedProduct(
    clientId: string,
    productId: number,
    input: LinkRelatedProductInput
  ): Promise<
    Result<{ productId: number; relatedProductId: number; sortOrder: number }>
  > {
    if (productId === input.relatedProductId) {
      return fail(
        MenuErrors.CannotRelateSelf,
        `product ${productId} cannot relate to itself`
      );
    }

    try {
      return await db.transaction(async (tx) => {
        const matchedProducts = await MenuRepository.countClientProductsByIds(
          clientId,
          [productId, input.relatedProductId],
          tx
        );
        if (matchedProducts !== 2) {
          return fail(
            MenuErrors.ProductNotFound,
            `product ${productId} or ${input.relatedProductId} not found for client ${clientId}`
          );
        }

        const existingLink = await MenuRepository.findProductRelated(
          productId,
          input.relatedProductId,
          tx
        );
        if (existingLink) {
          return fail(
            MenuErrors.RelatedProductAlreadyExists,
            `related product ${input.relatedProductId} already linked to product ${productId}`
          );
        }

        const sortOrder = await MenuRepository.nextProductRelatedSortOrder(
          productId,
          tx
        );
        const created = await MenuRepository.insertProductRelated(
          {
            productId,
            relatedProductId: input.relatedProductId,
            sortOrder,
          },
          tx
        );
        await MenuRepository.touchConfig(clientId, tx);

        return ok(MenuRelatedService.toProductRelatedDto(created));
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return fail(
          MenuErrors.RelatedProductAlreadyExists,
          `related product ${input.relatedProductId} already linked to product ${productId}`
        );
      }
      throw error;
    }
  }

  static async unlinkRelatedProduct(
    clientId: string,
    productId: number,
    relatedProductId: number
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      const product = await MenuRepository.findProduct(clientId, productId, tx);
      if (!product) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${productId} not found for client ${clientId}`
        );
      }

      const deleted = await MenuRepository.deleteProductRelated(
        productId,
        relatedProductId,
        tx
      );
      if (deleted === 0) {
        return fail(
          MenuErrors.RelatedProductNotFound,
          `related product ${relatedProductId} not linked to product ${productId}`
        );
      }

      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  static async reorderRelatedProducts(
    clientId: string,
    productId: number,
    input: ReorderRelatedProductsInput
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      const product = await MenuRepository.findProduct(clientId, productId, tx);
      if (!product) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${productId} not found for client ${clientId}`
        );
      }

      const existingIds = await MenuRepository.listRelatedProductIds(
        productId,
        tx
      );
      if (!isExactIdPermutation(input.relatedProductIds, existingIds)) {
        return fail(
          MenuErrors.InvalidIds,
          `invalid related product reorder ids for product ${productId}`
        );
      }

      await MenuRepository.reorderProductRelated(
        productId,
        input.relatedProductIds,
        tx
      );
      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  private static toProductRelatedDto(row: ProductRelatedRow): {
    productId: number;
    relatedProductId: number;
    sortOrder: number;
  } {
    return {
      productId: row.productId,
      relatedProductId: row.relatedProductId,
      sortOrder: row.sortOrder,
    };
  }
}
