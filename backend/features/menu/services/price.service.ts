import { fail, ok, type Result } from "../../../common/result.ts";
import { db } from "../../../lib/db.ts";
import type { MenuPriceDto } from "../dtos/menu-read-dto.ts";
import type {
  CreatePriceOptionInput,
  ReorderIdsInput,
  UpdatePriceOptionInput,
} from "../dtos/menu-write-dto.ts";
import { MenuErrors } from "../errors.ts";
import { isExactIdPermutation, toPriceOptionDto } from "./helpers.ts";
import { MenuRepository } from "./repository.ts";

export class MenuPriceService {
  static async createPriceOption(
    clientId: string,
    productId: number,
    input: CreatePriceOptionInput
  ): Promise<Result<MenuPriceDto>> {
    if (input.discount > input.price) {
      return fail(
        MenuErrors.DiscountExceedsPrice,
        `discount ${input.discount} exceeds price ${input.price}`
      );
    }

    return db.transaction(async (tx) => {
      const product = await MenuRepository.findProduct(clientId, productId, tx);
      if (!product) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${productId} not found for client ${clientId}`
        );
      }

      const sortOrder = await MenuRepository.nextPriceOptionSortOrder(
        productId,
        tx
      );
      const created = await MenuRepository.insertPriceOption(
        {
          productId,
          nameEn: input.nameEn,
          nameAr: input.nameAr,
          price: input.price,
          discount: input.discount,
          sortOrder,
        },
        tx
      );
      await MenuRepository.touchConfig(clientId, tx);

      return ok(toPriceOptionDto(created));
    });
  }

  static async updatePriceOption(
    clientId: string,
    productId: number,
    id: number,
    input: UpdatePriceOptionInput
  ): Promise<Result<MenuPriceDto>> {
    return db.transaction(async (tx) => {
      const product = await MenuRepository.findProduct(clientId, productId, tx);
      if (!product) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${productId} not found for client ${clientId}`
        );
      }

      const current = await MenuRepository.findPriceOption(productId, id, tx);
      if (!current) {
        return fail(
          MenuErrors.PriceOptionNotFound,
          `price option ${id} not found on product ${productId}`
        );
      }

      const nextPrice = input.price ?? current.price;
      const nextDiscount = input.discount ?? current.discount;
      if (nextDiscount > nextPrice) {
        return fail(
          MenuErrors.DiscountExceedsPrice,
          `discount ${nextDiscount} exceeds price ${nextPrice}`
        );
      }

      const updated = await MenuRepository.updatePriceOption(
        productId,
        id,
        {
          nameEn: input.nameEn,
          nameAr: input.nameAr,
          price: input.price,
          discount: input.discount,
        },
        tx
      );
      if (!updated) {
        return fail(
          MenuErrors.PriceOptionNotFound,
          `price option ${id} vanished on product ${productId}`
        );
      }

      await MenuRepository.touchConfig(clientId, tx);
      return ok(toPriceOptionDto(updated));
    });
  }

  static async deletePriceOption(
    clientId: string,
    productId: number,
    id: number
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      const product = await MenuRepository.findProduct(clientId, productId, tx);
      if (!product) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${productId} not found for client ${clientId}`
        );
      }

      const deleted = await MenuRepository.deletePriceOption(productId, id, tx);
      if (deleted === 0) {
        return fail(
          MenuErrors.PriceOptionNotFound,
          `price option ${id} not found on product ${productId}`
        );
      }

      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  static async reorderPriceOptions(
    clientId: string,
    productId: number,
    input: ReorderIdsInput
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      const product = await MenuRepository.findProduct(clientId, productId, tx);
      if (!product) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${productId} not found for client ${clientId}`
        );
      }

      const existingIds = await MenuRepository.listPriceOptionIds(
        productId,
        tx
      );
      if (!isExactIdPermutation(input.ids, existingIds)) {
        return fail(
          MenuErrors.InvalidIds,
          `invalid price option reorder ids for product ${productId}`
        );
      }

      await MenuRepository.reorderPriceOptions(productId, input.ids, tx);
      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }
}
