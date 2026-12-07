import { fail, ok, type Result } from "../../../common/results.ts";
import { db } from "../../../db.ts";
import { uploadImage } from "../../../util/r2.ts";
import type { MenuPriceDto, MenuProductDto } from "../dtos/menu-read-dto.ts";
import type {
  CreateProductInput,
  DeleteProductResponseDto,
  ListProductsQuery,
  ReorderProductsInput,
  UpdateProductInput,
} from "../dtos/menu-write-dto.ts";
import { MenuErrors } from "../errors.ts";
import {
  convertToWebp,
  isExactIdPermutation,
  toPriceOptionDto,
} from "./helpers.ts";
import { MenuRepository, type ProductRow } from "./repository.ts";

const PRODUCT_IMAGE_MAX_DIMENSION = 800;

export class MenuProductService {
  static async listProducts(
    clientId: string,
    query: ListProductsQuery
  ): Promise<Result<MenuProductDto[]>> {
    const [hasConfig, products, prices] = await Promise.all([
      MenuRepository.configExists(clientId),
      MenuRepository.listProducts(clientId, query.categoryId),
      MenuRepository.listPriceOptionsForProducts(clientId, query.categoryId),
    ]);
    if (!hasConfig) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientId}`
      );
    }

    const pricesByProduct = new Map<number, MenuPriceDto[]>();
    for (const row of prices) {
      const list = pricesByProduct.get(row.productId) ?? [];
      list.push(toPriceOptionDto(row));
      pricesByProduct.set(row.productId, list);
    }

    return ok(
      products.map((row) =>
        MenuProductService.toProductDto(row, pricesByProduct.get(row.id) ?? [])
      )
    );
  }

  static async createProduct(
    clientId: string,
    input: CreateProductInput
  ): Promise<Result<MenuProductDto>> {
    return db.transaction(async (tx) => {
      const category = await MenuRepository.findCategory(
        clientId,
        input.categoryId,
        tx
      );
      if (!category) {
        return fail(
          MenuErrors.CategoryNotFound,
          `category ${input.categoryId} not found for client ${clientId}`
        );
      }

      const sortOrder = await MenuRepository.nextProductSortOrder(
        clientId,
        input.categoryId,
        tx
      );
      const created = await MenuRepository.insertProduct(
        {
          clientId,
          categoryId: input.categoryId,
          nameEn: input.nameEn,
          nameAr: input.nameAr,
          descriptionEn: input.descriptionEn,
          descriptionAr: input.descriptionAr,
          image: "",
          availability: input.availability,
          badge: input.badge,
          isSinglePrice: input.isSinglePrice,
          sortOrder,
        },
        tx
      );
      await MenuRepository.touchConfig(clientId, tx);

      return ok(MenuProductService.toProductDto(created, []));
    });
  }

  static async updateProduct(
    clientId: string,
    id: number,
    input: UpdateProductInput
  ): Promise<Result<MenuProductDto>> {
    return db.transaction(async (tx) => {
      const current = await MenuRepository.findProduct(clientId, id, tx);
      if (!current) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${id} not found for client ${clientId}`
        );
      }

      let nextSortOrder: number | undefined;
      if (
        input.categoryId !== undefined &&
        input.categoryId !== current.categoryId
      ) {
        const category = await MenuRepository.findCategory(
          clientId,
          input.categoryId,
          tx
        );
        if (!category) {
          return fail(
            MenuErrors.CategoryNotFound,
            `category ${input.categoryId} not found for client ${clientId}`
          );
        }
        nextSortOrder = await MenuRepository.nextProductSortOrder(
          clientId,
          input.categoryId,
          tx
        );
      } else if (input.categoryId !== undefined) {
        const category = await MenuRepository.findCategory(
          clientId,
          input.categoryId,
          tx
        );
        if (!category) {
          return fail(
            MenuErrors.CategoryNotFound,
            `category ${input.categoryId} not found for client ${clientId}`
          );
        }
      }

      const updated = await MenuRepository.updateProduct(
        clientId,
        id,
        {
          categoryId: input.categoryId,
          nameEn: input.nameEn,
          nameAr: input.nameAr,
          descriptionEn: input.descriptionEn,
          descriptionAr: input.descriptionAr,
          image: input.image,
          availability: input.availability,
          badge: input.badge,
          isSinglePrice: input.isSinglePrice,
          sortOrder: nextSortOrder,
        },
        tx
      );
      if (!updated) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${id} vanished for client ${clientId}`
        );
      }

      const prices = await MenuRepository.listPriceOptionsByProduct(id, tx);
      await MenuRepository.touchConfig(clientId, tx);

      return ok(
        MenuProductService.toProductDto(updated, prices.map(toPriceOptionDto))
      );
    });
  }

  static async deleteProduct(
    clientId: string,
    id: number
  ): Promise<Result<DeleteProductResponseDto>> {
    return db.transaction(async (tx) => {
      const existing = await MenuRepository.findProduct(clientId, id, tx);
      if (!existing) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${id} not found for client ${clientId}`
        );
      }

      const usedInPairings = await MenuRepository.countProductPairings(
        clientId,
        id,
        tx
      );
      const usedAsRelated = await MenuRepository.countProductUsedAsRelated(
        clientId,
        id,
        tx
      );
      const isSignature = await MenuRepository.isProductSignature(
        clientId,
        id,
        tx
      );

      const deleted = await MenuRepository.deleteProduct(clientId, id, tx);
      await MenuRepository.touchConfig(clientId, tx);

      return ok({
        deleted,
        usedInPairings,
        usedAsRelated,
        isSignature,
      });
    });
  }

  static async uploadProductImage(
    clientId: string,
    id: number,
    file: File
  ): Promise<Result<MenuProductDto>> {
    const existing = await MenuRepository.findProduct(clientId, id);
    if (!existing) {
      return fail(
        MenuErrors.ProductNotFound,
        `product ${id} not found for client ${clientId}`
      );
    }

    const converted = await convertToWebp(file, PRODUCT_IMAGE_MAX_DIMENSION);
    if (!converted.isSuccess) {
      return converted;
    }

    const publicUrl = await uploadImage(
      `${clientId}/products/${id}.webp`,
      converted.value,
      "image/webp"
    );

    return db.transaction(async (tx) => {
      const updated = await MenuRepository.updateProduct(
        clientId,
        id,
        { image: publicUrl },
        tx
      );
      if (!updated) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${id} vanished for client ${clientId}`
        );
      }

      const prices = await MenuRepository.listPriceOptionsByProduct(id, tx);
      await MenuRepository.touchConfig(clientId, tx);

      return ok(
        MenuProductService.toProductDto(updated, prices.map(toPriceOptionDto))
      );
    });
  }

  static async reorderProducts(
    clientId: string,
    input: ReorderProductsInput
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      const category = await MenuRepository.findCategory(
        clientId,
        input.categoryId,
        tx
      );
      if (!category) {
        return fail(
          MenuErrors.CategoryNotFound,
          `category ${input.categoryId} not found for client ${clientId}`
        );
      }

      const existingIds = await MenuRepository.listProductIdsInCategory(
        clientId,
        input.categoryId,
        tx
      );
      if (!isExactIdPermutation(input.ids, existingIds)) {
        return fail(
          MenuErrors.InvalidIds,
          `invalid product reorder ids for category ${input.categoryId} of client ${clientId}`
        );
      }

      await MenuRepository.reorderProductsInCategory(
        clientId,
        input.categoryId,
        input.ids,
        tx
      );
      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  private static toProductDto(
    row: ProductRow,
    prices: MenuPriceDto[]
  ): MenuProductDto {
    return {
      id: row.id,
      categoryId: row.categoryId,
      name: { en: row.nameEn, ar: row.nameAr },
      description: { en: row.descriptionEn, ar: row.descriptionAr },
      image: row.image,
      availability: row.availability,
      badge: row.badge,
      isSinglePrice: row.isSinglePrice,
      prices,
      addOns: [],
      oftenOrderedWith: [],
    };
  }
}
