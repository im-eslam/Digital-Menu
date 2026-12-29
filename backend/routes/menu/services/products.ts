import { Result } from "../../../common/returns.ts";
import { db, type DbExecutor } from "../../../lib/db.ts";
import type { MenuProductAddon } from "../../../models/menu-product-addons.ts";
import type { MenuProductPrice } from "../../../models/menu-product-prices.ts";
import type { MenuProductRelated } from "../../../models/menu-product-related.ts";
import type { MenuProduct } from "../../../models/menu-products.ts";
import { MenuCategoryRepository } from "../../../repositories/menu-categories.ts";
import { MenuConfigRepository } from "../../../repositories/menu-config.ts";
import { MenuProductAddonRepository } from "../../../repositories/menu-product-addons.ts";
import { MenuProductPriceRepository } from "../../../repositories/menu-product-prices.ts";
import { MenuProductRelatedRepository } from "../../../repositories/menu-product-related.ts";
import {
  MenuProductRepository,
  type InsertMenuProductValues,
  type UpdateMenuProductPatch,
} from "../../../repositories/menu-products.ts";
import {
  toMenuProduct,
  toMenuProductAddon,
  toMenuProductPrice,
  toMenuProductRelated,
  type MenuProductDto,
} from "../dtos/read/products.ts";
import type {
  CreateManyMenuProductsInput,
  CreateMenuProductInput,
  ListMenuProductsQuery,
  ReorderMenuProductsInput,
  UpdateManyMenuProductsInput,
  UpdateMenuProductInput,
  UpdateMenuProductItemInput,
} from "../dtos/write/products.ts";
import { MenuProductErrors } from "../errors/products.ts";
import { ProductAddons } from "./products/_addons.ts";
import { ProductImages } from "./products/_images.ts";
import { ProductPrices } from "./products/_prices.ts";
import { ProductRelated } from "./products/_related.ts";

function groupByProduct<TRow extends { productId: number }, TDto>(
  rows: readonly TRow[],
  mapRow: (row: TRow) => TDto
): Map<number, TDto[]> {
  const grouped = new Map<number, TDto[]>();
  for (const row of rows) {
    const list = grouped.get(row.productId);
    if (list) {
      list.push(mapRow(row));
    } else {
      grouped.set(row.productId, [mapRow(row)]);
    }
  }
  return grouped;
}

function assembleProducts(
  products: readonly MenuProduct[],
  prices: readonly MenuProductPrice[],
  addons: readonly MenuProductAddon[],
  related: readonly MenuProductRelated[]
): MenuProductDto[] {
  const pricesByProduct = groupByProduct(prices, toMenuProductPrice);
  const addonsByProduct = groupByProduct(addons, toMenuProductAddon);
  const relatedByProduct = groupByProduct(related, toMenuProductRelated);

  return products.map((row) =>
    toMenuProduct(row, {
      prices: pricesByProduct.get(row.id) ?? [],
      addons: addonsByProduct.get(row.id) ?? [],
      related: relatedByProduct.get(row.id) ?? [],
    })
  );
}

async function loadProduct(
  row: MenuProduct,
  executor: DbExecutor = db
): Promise<MenuProductDto> {
  const [prices, addons, related] = await Promise.all([
    MenuProductPriceRepository.listByProduct(row.id, executor),
    MenuProductAddonRepository.listByProduct(row.id, executor),
    MenuProductRelatedRepository.listByProduct(row.id, executor),
  ]);

  return toMenuProduct(row, {
    prices: prices.map(toMenuProductPrice),
    addons: addons.map(toMenuProductAddon),
    related: related.map(toMenuProductRelated),
  });
}

async function validateCategories(
  configId: number,
  categoryIds: readonly (number | null)[],
  tx: DbExecutor
): Promise<Result<void>> {
  const uniqueIds = [
    ...new Set(categoryIds.filter((id): id is number => id !== null)),
  ];
  if (uniqueIds.length === 0) return Result.ok();

  if (uniqueIds.length === 1) {
    const row = await MenuCategoryRepository.getById(
      configId,
      uniqueIds[0],
      tx
    );
    if (!row) {
      return Result.fail(
        MenuProductErrors.CategoryNotFound,
        `category ${uniqueIds[0]} not found for configId=${configId}`
      );
    }
    return Result.ok();
  }

  const categories = await MenuCategoryRepository.list(configId, tx);
  const validIds = new Set(categories.map((row) => row.id));
  for (const id of uniqueIds) {
    if (!validIds.has(id)) {
      return Result.fail(
        MenuProductErrors.CategoryNotFound,
        `category ${id} not found for configId=${configId}`
      );
    }
  }
  return Result.ok();
}

function buildProductScalarPatch(
  current: MenuProduct,
  item: UpdateMenuProductItemInput
): UpdateMenuProductPatch {
  const patch: UpdateMenuProductPatch = {};
  if (item.nameEn !== undefined && item.nameEn !== current.nameEn) {
    patch.nameEn = item.nameEn;
  }
  if (item.nameAr !== undefined && item.nameAr !== current.nameAr) {
    patch.nameAr = item.nameAr;
  }
  if (
    item.descriptionEn !== undefined &&
    item.descriptionEn !== current.descriptionEn
  ) {
    patch.descriptionEn = item.descriptionEn;
  }
  if (
    item.descriptionAr !== undefined &&
    item.descriptionAr !== current.descriptionAr
  ) {
    patch.descriptionAr = item.descriptionAr;
  }
  if (
    item.isAvailable !== undefined &&
    item.isAvailable !== current.isAvailable
  ) {
    patch.isAvailable = item.isAvailable;
  }
  if (item.badge !== undefined && item.badge !== current.badge) {
    patch.badge = item.badge;
  }
  return patch;
}

export class MenuProductService {
  static async list(
    configId: number,
    query: ListMenuProductsQuery
  ): Promise<Result<MenuProductDto[]>> {
    const allCategories = query.categoryId === undefined;
    const categoryId = query.categoryId ?? null;

    const [products, prices, addons, related] = await Promise.all([
      allCategories
        ? MenuProductRepository.list(configId)
        : MenuProductRepository.listByCategory(configId, categoryId),
      allCategories
        ? MenuProductPriceRepository.list(configId)
        : MenuProductPriceRepository.listByCategory(configId, categoryId),
      allCategories
        ? MenuProductAddonRepository.list(configId)
        : MenuProductAddonRepository.listByCategory(configId, categoryId),
      allCategories
        ? MenuProductRelatedRepository.list(configId)
        : MenuProductRelatedRepository.listByCategory(configId, categoryId),
    ]);

    return Result.ok(assembleProducts(products, prices, addons, related));
  }

  static async getById(
    configId: number,
    id: number
  ): Promise<Result<MenuProductDto>> {
    const row = await MenuProductRepository.getById(configId, id);
    if (!row) {
      return Result.fail(
        MenuProductErrors.ProductNotFound,
        `product ${id} not found for configId=${configId}`
      );
    }

    return Result.ok(await loadProduct(row));
  }

  static async create(
    configId: number,
    input: CreateMenuProductInput
  ): Promise<Result<MenuProductDto>> {
    const batch = await MenuProductService.createMany(configId, {
      items: [input],
    });
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async createMany(
    configId: number,
    input: CreateManyMenuProductsInput
  ): Promise<Result<MenuProductDto[]>> {
    return db.transaction(async (tx) => {
      const categoryCheck = await validateCategories(
        configId,
        input.items.map((item) => item.categoryId),
        tx
      );
      if (!categoryCheck.isSuccess) return categoryCheck;

      const addonCheck = await ProductAddons.validateOwnership(
        configId,
        input.items.flatMap((item) =>
          item.addons.map((addon) => addon.addonId)
        ),
        tx
      );
      if (!addonCheck.isSuccess) return addonCheck;

      const relatedCheck = await ProductRelated.validateTargetsExist(
        configId,
        input.items.flatMap((item) => item.related),
        tx
      );
      if (!relatedCheck.isSuccess) return relatedCheck;

      const nextSortByCategory = new Map<number | null, number>();
      const productValues: InsertMenuProductValues[] = [];

      for (const item of input.items) {
        let sortOrder = nextSortByCategory.get(item.categoryId);
        if (sortOrder === undefined) {
          sortOrder = await MenuProductRepository.nextSortOrder(
            configId,
            item.categoryId,
            tx
          );
        }
        nextSortByCategory.set(item.categoryId, sortOrder + 1);

        productValues.push({
          configId,
          categoryId: item.categoryId,
          nameEn: item.nameEn,
          nameAr: item.nameAr,
          descriptionEn: item.descriptionEn,
          descriptionAr: item.descriptionAr,
          image: null,
          isAvailable: item.isAvailable,
          badge: item.badge,
          sortOrder,
        });
      }

      const createdProducts = await MenuProductRepository.insertMany(
        productValues,
        tx
      );

      const prices = await ProductPrices.insertForProducts(
        configId,
        createdProducts,
        input.items,
        tx
      );
      const addons = await ProductAddons.insertForProducts(
        configId,
        createdProducts,
        input.items,
        tx
      );
      const related = await ProductRelated.insertForProducts(
        configId,
        createdProducts,
        input.items,
        tx
      );

      await MenuConfigRepository.touch(configId, tx);

      return Result.ok(
        assembleProducts(createdProducts, prices, addons, related)
      );
    });
  }

  static async update(
    configId: number,
    id: number,
    input: UpdateMenuProductInput
  ): Promise<Result<MenuProductDto>> {
    const batch = await MenuProductService.updateMany(configId, {
      items: [{ id, ...input }],
    });
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async updateMany(
    configId: number,
    input: UpdateManyMenuProductsInput
  ): Promise<Result<MenuProductDto[]>> {
    return db.transaction(async (tx) => {
      const existingById = new Map<number, MenuProduct>();
      if (input.items.length === 1) {
        const row = await MenuProductRepository.getById(
          configId,
          input.items[0].id,
          tx
        );
        if (row) existingById.set(row.id, row);
      } else {
        const rows = await MenuProductRepository.list(configId, tx);
        for (const row of rows) existingById.set(row.id, row);
      }

      for (const item of input.items) {
        if (!existingById.has(item.id)) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${item.id} not found for configId=${configId}`
          );
        }
      }

      const selfCheck = ProductRelated.validateNoSelf(input.items);
      if (!selfCheck.isSuccess) return selfCheck;

      const categoryCheck = await validateCategories(
        configId,
        input.items
          .map((item) => item.categoryId)
          .filter((id): id is number | null => id !== undefined),
        tx
      );
      if (!categoryCheck.isSuccess) return categoryCheck;

      const addonCheck = await ProductAddons.validateOwnership(
        configId,
        input.items.flatMap((item) =>
          item.addons ? item.addons.map((addon) => addon.addonId) : []
        ),
        tx
      );
      if (!addonCheck.isSuccess) return addonCheck;

      const relatedCheck = await ProductRelated.validateTargetsExist(
        configId,
        input.items.flatMap((item) => item.related ?? []),
        tx
      );
      if (!relatedCheck.isSuccess) return relatedCheck;

      const priceIdsCheck = await ProductPrices.validateIdsExist(
        configId,
        input.items,
        tx
      );
      if (!priceIdsCheck.isSuccess) return priceIdsCheck;

      const nextSortByCategory = new Map<number | null, number>();
      const results: MenuProductDto[] = [];
      let anyChanged = false;

      for (const item of input.items) {
        const current = existingById.get(item.id)!;
        const patch = buildProductScalarPatch(current, item);

        if (
          item.categoryId !== undefined &&
          item.categoryId !== current.categoryId
        ) {
          let nextSort = nextSortByCategory.get(item.categoryId);
          if (nextSort === undefined) {
            nextSort = await MenuProductRepository.nextSortOrder(
              configId,
              item.categoryId,
              tx
            );
          }
          nextSortByCategory.set(item.categoryId, nextSort + 1);
          patch.categoryId = item.categoryId;
          patch.sortOrder = nextSort;
        }

        let productRow = current;
        if (Object.keys(patch).length > 0) {
          const updated = await MenuProductRepository.update(
            configId,
            item.id,
            patch,
            tx
          );
          if (!updated) {
            return Result.fail(
              MenuProductErrors.ProductNotFound,
              `product ${item.id} vanished before update for configId=${configId}`
            );
          }
          productRow = updated;
          anyChanged = true;
        }

        const pricesRes = await ProductPrices.sync(
          configId,
          item.id,
          item.prices,
          tx
        );
        if (pricesRes.changed) anyChanged = true;

        const addonsRes = await ProductAddons.sync(
          configId,
          item.id,
          item.addons,
          tx
        );
        if (addonsRes.changed) anyChanged = true;

        const relatedRes = await ProductRelated.sync(
          configId,
          item.id,
          item.related,
          tx
        );
        if (relatedRes.changed) anyChanged = true;

        results.push(
          toMenuProduct(productRow, {
            prices: pricesRes.rows.map(toMenuProductPrice),
            addons: addonsRes.rows.map(toMenuProductAddon),
            related: relatedRes.rows.map(toMenuProductRelated),
          })
        );
      }

      if (anyChanged) {
        await MenuConfigRepository.touch(configId, tx);
      }

      return Result.ok(results);
    });
  }

  static async delete(configId: number, id: number): Promise<Result<void>> {
    const deletedImage = await db.transaction(
      async (tx): Promise<Result<string | null>> => {
        const current = await MenuProductRepository.getById(configId, id, tx);
        if (!current) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${id} not found for configId=${configId}`
          );
        }

        await MenuProductRepository.delete(configId, id, tx);
        await MenuConfigRepository.touch(configId, tx);
        return Result.ok(current.image);
      }
    );

    if (!deletedImage.isSuccess) return deletedImage;

    await ProductImages.delete(deletedImage.value);
    return Result.ok();
  }

  static async deleteMany(
    configId: number,
    ids: readonly number[]
  ): Promise<Result<{ deleted: number }>> {
    const deleted = await db.transaction(
      async (
        tx
      ): Promise<Result<{ deleted: number; images: (string | null)[] }>> => {
        const existing = await MenuProductRepository.list(configId, tx);
        const targetIds = new Set(ids);
        const images = existing
          .filter((row) => targetIds.has(row.id) && row.image !== null)
          .map((row) => row.image);

        const count = await MenuProductRepository.deleteMany(configId, ids, tx);
        if (count > 0) {
          await MenuConfigRepository.touch(configId, tx);
        }

        return Result.ok({ deleted: count, images });
      }
    );

    if (!deleted.isSuccess) return deleted;

    await ProductImages.deleteMany(deleted.value.images);
    return Result.ok({ deleted: deleted.value.deleted });
  }

  static async reorder(
    configId: number,
    input: ReorderMenuProductsInput
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const categoryCheck = await validateCategories(
        configId,
        [input.categoryId],
        tx
      );
      if (!categoryCheck.isSuccess) return categoryCheck;

      const rows = await MenuProductRepository.listByCategory(
        configId,
        input.categoryId,
        tx
      );
      const existingIds = new Set(rows.map((row) => row.id));
      const uniqueSubmitted = new Set(input.ids);
      if (
        input.ids.length !== existingIds.size ||
        uniqueSubmitted.size !== existingIds.size ||
        !input.ids.every((id) => existingIds.has(id))
      ) {
        return Result.fail(
          MenuProductErrors.InvalidIds,
          `invalid product reorder ids for categoryId=${String(input.categoryId)} configId=${configId}`
        );
      }

      const alreadyOrdered = rows.every(
        (row, index) => row.id === input.ids[index] && row.sortOrder === index
      );
      if (alreadyOrdered) {
        return Result.ok();
      }

      await MenuProductRepository.reorder(
        configId,
        input.categoryId,
        input.ids,
        tx
      );
      await MenuConfigRepository.touch(configId, tx);
      return Result.ok();
    });
  }

  static async uploadImage(
    configId: number,
    clientId: string,
    id: number,
    file: File
  ): Promise<Result<MenuProductDto>> {
    const existing = await MenuProductRepository.getById(configId, id);
    if (!existing) {
      return Result.fail(
        MenuProductErrors.ProductNotFound,
        `product ${id} not found for configId=${configId}`
      );
    }

    return ProductImages.replace(clientId, id, file, (imageUrl) =>
      db.transaction(async (tx) => {
        const current = await MenuProductRepository.getById(configId, id, tx);
        if (!current) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${id} vanished before image update for configId=${configId}`
          );
        }

        const updated = await MenuProductRepository.update(
          configId,
          id,
          { image: imageUrl },
          tx
        );
        if (!updated) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${id} vanished during image update for configId=${configId}`
          );
        }

        await MenuConfigRepository.touch(configId, tx);
        const dto = await loadProduct(updated, tx);
        return Result.ok({ value: dto, previousUrl: current.image });
      })
    );
  }

  static async deleteImage(
    configId: number,
    id: number
  ): Promise<Result<void>> {
    const deletedImage = await db.transaction(
      async (tx): Promise<Result<string | null>> => {
        const current = await MenuProductRepository.getById(configId, id, tx);
        if (!current) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${id} not found for configId=${configId}`
          );
        }

        if (current.image === null) {
          return Result.ok(null);
        }

        await MenuProductRepository.update(configId, id, { image: null }, tx);
        await MenuConfigRepository.touch(configId, tx);
        return Result.ok(current.image);
      }
    );

    if (!deletedImage.isSuccess) return deletedImage;

    await ProductImages.delete(deletedImage.value);
    return Result.ok();
  }
}
