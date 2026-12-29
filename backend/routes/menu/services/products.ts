import { randomUUID } from "node:crypto";
import { Result } from "../../../common/returns.ts";
import { db, type DbExecutor } from "../../../lib/db.ts";
import { logger } from "../../../lib/logger.ts";
import {
  deleteObject,
  deleteObjects,
  extractKeyFromPublicUrl,
  uploadObject,
  type UploadedObject,
} from "../../../lib/r2.ts";
import type { MenuProductAddon } from "../../../models/menu-product-addons.ts";
import type { MenuProductPrice } from "../../../models/menu-product-prices.ts";
import type { MenuProductRelated } from "../../../models/menu-product-related.ts";
import type { MenuProduct } from "../../../models/menu-products.ts";
import { MenuAddonRepository } from "../../../repositories/menu-addons.ts";
import { MenuCategoryRepository } from "../../../repositories/menu-categories.ts";
import { MenuConfigRepository } from "../../../repositories/menu-config.ts";
import {
  MenuProductAddonRepository,
  type InsertMenuProductAddonValues,
  type UpdateMenuProductAddonEntry,
  type UpdateMenuProductAddonPatch,
} from "../../../repositories/menu-product-addons.ts";
import {
  MenuProductPriceRepository,
  type InsertMenuProductPriceValues,
  type UpdateMenuProductPriceEntry,
  type UpdateMenuProductPricePatch,
} from "../../../repositories/menu-product-prices.ts";
import {
  MenuProductRelatedRepository,
  type InsertMenuProductRelatedValues,
  type UpdateMenuProductRelatedEntry,
} from "../../../repositories/menu-product-related.ts";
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
import { IMAGE_MIME_EXTENSIONS } from "../dtos/write/_lib.ts";
import type {
  CreateManyMenuProductsInput,
  CreateMenuProductInput,
  ListMenuProductsQuery,
  MenuProductAddonInput,
  ReorderMenuProductsInput,
  SyncMenuProductPriceInput,
  UpdateManyMenuProductsInput,
  UpdateMenuProductInput,
  UpdateMenuProductItemInput,
} from "../dtos/write/products.ts";
import { MenuProductErrors } from "../errors/products.ts";

class ProductAssembler {
  static assemble(
    products: readonly MenuProduct[],
    prices: readonly MenuProductPrice[],
    addons: readonly MenuProductAddon[],
    related: readonly MenuProductRelated[]
  ): MenuProductDto[] {
    const pricesByProduct = ProductAssembler.groupByProduct(
      prices,
      toMenuProductPrice
    );
    const addonsByProduct = ProductAssembler.groupByProduct(
      addons,
      toMenuProductAddon
    );
    const relatedByProduct = ProductAssembler.groupByProduct(
      related,
      toMenuProductRelated
    );

    return products.map((row) =>
      toMenuProduct(row, {
        prices: pricesByProduct.get(row.id) ?? [],
        addons: addonsByProduct.get(row.id) ?? [],
        related: relatedByProduct.get(row.id) ?? [],
      })
    );
  }

  static async load(
    row: MenuProduct,
    executor: DbExecutor = db
  ): Promise<MenuProductDto> {
    const [prices, addons, related] =
      executor === db
        ? await Promise.all([
            MenuProductPriceRepository.listByProduct(row.id, executor),
            MenuProductAddonRepository.listByProduct(row.id, executor),
            MenuProductRelatedRepository.listByProduct(row.id, executor),
          ])
        : [
            await MenuProductPriceRepository.listByProduct(row.id, executor),
            await MenuProductAddonRepository.listByProduct(row.id, executor),
            await MenuProductRelatedRepository.listByProduct(row.id, executor),
          ];

    return toMenuProduct(row, {
      prices: prices.map(toMenuProductPrice),
      addons: addons.map(toMenuProductAddon),
      related: related.map(toMenuProductRelated),
    });
  }

  private static groupByProduct<TRow extends { productId: number }, TDto>(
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
}

class ProductPrices {
  static async validateIds(
    configId: number,
    checks: readonly { productId: number; priceIds: readonly number[] }[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const nonEmpty = checks.filter((entry) => entry.priceIds.length > 0);
    if (nonEmpty.length === 0) return Result.ok();

    const rows =
      nonEmpty.length === 1
        ? await MenuProductPriceRepository.listByProduct(
            nonEmpty[0].productId,
            tx
          )
        : await MenuProductPriceRepository.list(configId, tx);

    const ownerByPriceId = new Map(rows.map((row) => [row.id, row.productId]));

    for (const { productId, priceIds } of nonEmpty) {
      for (const priceId of priceIds) {
        if (ownerByPriceId.get(priceId) !== productId) {
          return Result.fail(
            MenuProductErrors.PriceNotFound,
            `price ${priceId} not found for productId=${productId}`
          );
        }
      }
    }

    return Result.ok();
  }

  static async insertMany(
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
    if (nextPrices === undefined) return { rows: current, changed: false };

    const { toDeleteIds, toUpdate, toInsert } = ProductPrices.diff(
      configId,
      productId,
      current,
      nextPrices
    );
    if (
      toDeleteIds.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    // Delete before update/insert so switching to or replacing a single unlabeled price never hits ix_menu_product_prices_single_unlabeled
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

  private static diff(
    configId: number,
    productId: number,
    current: readonly MenuProductPrice[],
    next: readonly SyncMenuProductPriceInput[]
  ) {
    const currentById = new Map(current.map((row) => [row.id, row]));
    const keptIds = new Set(
      next.map((item) => item.id).filter((id): id is number => id !== undefined)
    );
    const toDeleteIds = current
      .filter((row) => !keptIds.has(row.id))
      .map((row) => row.id);
    const toUpdate: UpdateMenuProductPriceEntry[] = [];
    const toInsert: InsertMenuProductPriceValues[] = [];

    next.forEach((item, sortOrder) => {
      if (item.id !== undefined) {
        const patch = ProductPrices.buildPatch(
          currentById.get(item.id)!,
          item,
          sortOrder
        );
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

    return { toDeleteIds, toUpdate, toInsert };
  }

  private static buildPatch(
    prev: MenuProductPrice,
    next: SyncMenuProductPriceInput,
    sortOrder: number
  ): UpdateMenuProductPricePatch {
    const patch: UpdateMenuProductPricePatch = {};
    if (next.nameEn !== prev.nameEn) patch.nameEn = next.nameEn;
    if (next.nameAr !== prev.nameAr) patch.nameAr = next.nameAr;
    if (next.price !== prev.price) patch.price = next.price;
    if (next.discount !== prev.discount) patch.discount = next.discount;
    if (sortOrder !== prev.sortOrder) patch.sortOrder = sortOrder;
    return patch;
  }
}

class ProductAddons {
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

  static async insertMany(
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
    if (nextAddons === undefined) return { rows: current, changed: false };

    const { toDeleteAddonIds, toUpdate, toInsert } = ProductAddons.diff(
      configId,
      productId,
      current,
      nextAddons
    );
    if (
      toDeleteAddonIds.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    if (toDeleteAddonIds.length > 0) {
      await MenuProductAddonRepository.deleteMany(
        productId,
        toDeleteAddonIds,
        tx
      );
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

  private static diff(
    configId: number,
    productId: number,
    current: readonly MenuProductAddon[],
    next: readonly MenuProductAddonInput[]
  ) {
    const currentByAddonId = new Map(current.map((row) => [row.addonId, row]));
    const nextIds = new Set(next.map((item) => item.addonId));
    const toDeleteAddonIds = current
      .filter((row) => !nextIds.has(row.addonId))
      .map((row) => row.addonId);
    const toUpdate: UpdateMenuProductAddonEntry[] = [];
    const toInsert: InsertMenuProductAddonValues[] = [];

    next.forEach((item, sortOrder) => {
      const prev = currentByAddonId.get(item.addonId);
      if (prev) {
        const patch = ProductAddons.buildPatch(prev, item, sortOrder);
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

    return { toDeleteAddonIds, toUpdate, toInsert };
  }

  private static buildPatch(
    prev: MenuProductAddon,
    next: MenuProductAddonInput,
    sortOrder: number
  ): UpdateMenuProductAddonPatch {
    const patch: UpdateMenuProductAddonPatch = {};
    if (next.isBaristaWay !== prev.isBaristaWay) {
      patch.isBaristaWay = next.isBaristaWay;
    }
    if (sortOrder !== prev.sortOrder) patch.sortOrder = sortOrder;
    return patch;
  }
}

class ProductRelated {
  static validateNoSelf(
    checks: readonly { productId: number; relatedIds?: readonly number[] }[]
  ): Result<void> {
    for (const { productId, relatedIds } of checks) {
      if (relatedIds !== undefined && relatedIds.includes(productId)) {
        return Result.fail(
          MenuProductErrors.CannotRelateSelf,
          `product ${productId} cannot relate to itself`
        );
      }
    }
    return Result.ok();
  }

  static async validateTargets(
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

  static async insertMany(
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
    if (nextRelatedIds === undefined) return { rows: current, changed: false };

    const { toDeleteRelatedIds, toUpdate, toInsert } = ProductRelated.diff(
      configId,
      productId,
      current,
      nextRelatedIds
    );
    if (
      toDeleteRelatedIds.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    if (toDeleteRelatedIds.length > 0) {
      await MenuProductRelatedRepository.deleteMany(
        productId,
        toDeleteRelatedIds,
        tx
      );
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

  private static diff(
    configId: number,
    productId: number,
    current: readonly MenuProductRelated[],
    next: readonly number[]
  ) {
    const currentByTargetId = new Map(
      current.map((row) => [row.relatedProductId, row])
    );
    const nextSet = new Set(next);
    const toDeleteRelatedIds = current
      .filter((row) => !nextSet.has(row.relatedProductId))
      .map((row) => row.relatedProductId);
    const toUpdate: UpdateMenuProductRelatedEntry[] = [];
    const toInsert: InsertMenuProductRelatedValues[] = [];

    next.forEach((relatedProductId, sortOrder) => {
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

    return { toDeleteRelatedIds, toUpdate, toInsert };
  }
}

class ProductImages {
  static async upload(
    clientId: string,
    productId: number,
    file: File
  ): Promise<UploadedObject> {
    const mime = file.type.toLowerCase();
    const ext = IMAGE_MIME_EXTENSIONS[mime] ?? "bin";
    const contentType = mime === "image/jpg" ? "image/jpeg" : mime;
    const key = `${clientId}/products/${productId}-${randomUUID().slice(0, 8)}.${ext}`;

    return uploadObject({
      key,
      body: Buffer.from(await file.arrayBuffer()),
      contentType,
      cacheControl: "public, max-age=31536000, immutable",
    });
  }

  static async persist(
    configId: number,
    id: number,
    imageUrl: string
  ): Promise<Result<{ dto: MenuProductDto; previousUrl: string | null }>> {
    return db.transaction(async (tx) => {
      const current = await MenuProductRepository.getById(configId, id, tx);
      if (!current) {
        return Result.fail(
          MenuProductErrors.ProductNotFound,
          `product ${id} not found for configId=${configId}`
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
      const dto = await ProductAssembler.load(updated, tx);
      return Result.ok({ dto, previousUrl: current.image });
    });
  }

  static async deleteKey(
    key: string,
    message = "Failed to delete product image from R2"
  ): Promise<void> {
    await deleteObject(key).catch((err: unknown) => {
      logger.warn({ err, key }, message);
    });
  }

  static async deleteByUrl(imageUrl: string | null): Promise<void> {
    if (!imageUrl) return;
    const key = extractKeyFromPublicUrl(imageUrl);
    if (!key) return;
    await ProductImages.deleteKey(key);
  }

  static async deleteManyByUrls(
    imageUrls: readonly (string | null)[]
  ): Promise<void> {
    const keys = imageUrls
      .filter((url): url is string => url !== null && url.length > 0)
      .map((url) => extractKeyFromPublicUrl(url))
      .filter((key): key is string => key !== null);

    if (keys.length === 0) return;
    await deleteObjects(keys).catch((err: unknown) => {
      logger.warn({ err, keys }, "Failed to delete product images from R2");
    });
  }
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

    return Result.ok(
      ProductAssembler.assemble(products, prices, addons, related)
    );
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

    return Result.ok(await ProductAssembler.load(row));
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
      const validation = await MenuProductService.validateCreates(
        configId,
        input.items,
        tx
      );
      if (!validation.isSuccess) return validation;

      const nextSortByCategory = new Map<number | null, number>();
      const productValues: InsertMenuProductValues[] = [];

      for (const item of input.items) {
        const sortOrder = await MenuProductService.assignNextSortOrder(
          configId,
          item.categoryId,
          nextSortByCategory,
          tx
        );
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
      const prices = await ProductPrices.insertMany(
        configId,
        createdProducts,
        input.items,
        tx
      );
      const addons = await ProductAddons.insertMany(
        configId,
        createdProducts,
        input.items,
        tx
      );
      const related = await ProductRelated.insertMany(
        configId,
        createdProducts,
        input.items,
        tx
      );

      await MenuConfigRepository.touch(configId, tx);

      return Result.ok(
        ProductAssembler.assemble(createdProducts, prices, addons, related)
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
      const existing = await MenuProductService.loadExisting(
        configId,
        input.items.map((item) => item.id),
        tx
      );
      if (!existing.isSuccess) return existing;

      const validation = await MenuProductService.validateUpdates(
        configId,
        input.items,
        tx
      );
      if (!validation.isSuccess) return validation;

      const nextSortByCategory = new Map<number | null, number>();
      const results: MenuProductDto[] = [];
      let anyChanged = false;

      for (const item of input.items) {
        const updated = await MenuProductService.applyUpdate(
          configId,
          existing.value.get(item.id)!,
          item,
          nextSortByCategory,
          tx
        );
        if (!updated.isSuccess) return updated;
        if (updated.value.changed) anyChanged = true;
        results.push(updated.value.dto);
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

    await ProductImages.deleteByUrl(deletedImage.value);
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

    await ProductImages.deleteManyByUrls(deleted.value.images);
    return Result.ok({ deleted: deleted.value.deleted });
  }

  static async reorder(
    configId: number,
    input: ReorderMenuProductsInput
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const categoryCheck = await MenuProductService.validateCategories(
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

    const uploaded = await ProductImages.upload(clientId, id, file);

    let saved: Result<{ dto: MenuProductDto; previousUrl: string | null }>;
    try {
      saved = await ProductImages.persist(configId, id, uploaded.url);
    } catch (error) {
      await ProductImages.deleteKey(
        uploaded.key,
        "Failed to roll back R2 upload"
      );
      throw error;
    }

    if (!saved.isSuccess) {
      await ProductImages.deleteKey(
        uploaded.key,
        "Failed to roll back R2 upload"
      );
      return saved;
    }

    if (saved.value.previousUrl && saved.value.previousUrl !== uploaded.url) {
      await ProductImages.deleteByUrl(saved.value.previousUrl);
    }

    return Result.ok(saved.value.dto);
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

    await ProductImages.deleteByUrl(deletedImage.value);
    return Result.ok();
  }

  private static async validateCategories(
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

  private static async assignNextSortOrder(
    configId: number,
    categoryId: number | null,
    cache: Map<number | null, number>,
    tx: DbExecutor
  ): Promise<number> {
    let nextSort = cache.get(categoryId);
    if (nextSort === undefined) {
      nextSort = await MenuProductRepository.nextSortOrder(
        configId,
        categoryId,
        tx
      );
    }
    cache.set(categoryId, nextSort + 1);
    return nextSort;
  }

  private static async loadExisting(
    configId: number,
    ids: readonly number[],
    tx: DbExecutor
  ): Promise<Result<Map<number, MenuProduct>>> {
    const byId = new Map<number, MenuProduct>();
    if (ids.length === 1) {
      const row = await MenuProductRepository.getById(configId, ids[0], tx);
      if (row) byId.set(row.id, row);
    } else {
      const rows = await MenuProductRepository.list(configId, tx);
      for (const row of rows) byId.set(row.id, row);
    }

    for (const id of ids) {
      if (!byId.has(id)) {
        return Result.fail(
          MenuProductErrors.ProductNotFound,
          `product ${id} not found for configId=${configId}`
        );
      }
    }

    return Result.ok(byId);
  }

  private static async validateCreates(
    configId: number,
    items: readonly CreateMenuProductInput[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const categoryCheck = await MenuProductService.validateCategories(
      configId,
      items.map((item) => item.categoryId),
      tx
    );
    if (!categoryCheck.isSuccess) return categoryCheck;

    const addonCheck = await ProductAddons.validateOwnership(
      configId,
      items.flatMap((item) => item.addons.map((addon) => addon.addonId)),
      tx
    );
    if (!addonCheck.isSuccess) return addonCheck;

    return ProductRelated.validateTargets(
      configId,
      items.flatMap((item) => item.related),
      tx
    );
  }

  private static async validateUpdates(
    configId: number,
    items: readonly UpdateMenuProductItemInput[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const selfCheck = ProductRelated.validateNoSelf(
      items.map((item) => ({ productId: item.id, relatedIds: item.related }))
    );
    if (!selfCheck.isSuccess) return selfCheck;

    const categoryCheck = await MenuProductService.validateCategories(
      configId,
      items
        .map((item) => item.categoryId)
        .filter((id): id is number | null => id !== undefined),
      tx
    );
    if (!categoryCheck.isSuccess) return categoryCheck;

    const addonCheck = await ProductAddons.validateOwnership(
      configId,
      items.flatMap((item) =>
        item.addons ? item.addons.map((addon) => addon.addonId) : []
      ),
      tx
    );
    if (!addonCheck.isSuccess) return addonCheck;

    const relatedCheck = await ProductRelated.validateTargets(
      configId,
      items.flatMap((item) => item.related ?? []),
      tx
    );
    if (!relatedCheck.isSuccess) return relatedCheck;

    return ProductPrices.validateIds(
      configId,
      items.map((item) => ({
        productId: item.id,
        priceIds: (item.prices ?? [])
          .map((price) => price.id)
          .filter((id): id is number => id !== undefined),
      })),
      tx
    );
  }

  private static buildScalarPatch(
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

  private static async applyUpdate(
    configId: number,
    current: MenuProduct,
    item: UpdateMenuProductItemInput,
    nextSortByCategory: Map<number | null, number>,
    tx: DbExecutor
  ): Promise<Result<{ dto: MenuProductDto; changed: boolean }>> {
    const patch = MenuProductService.buildScalarPatch(current, item);
    if (
      item.categoryId !== undefined &&
      item.categoryId !== current.categoryId
    ) {
      patch.categoryId = item.categoryId;
      patch.sortOrder = await MenuProductService.assignNextSortOrder(
        configId,
        item.categoryId,
        nextSortByCategory,
        tx
      );
    }

    let productRow = current;
    let changed = false;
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
      changed = true;
    }

    const pricesRes = await ProductPrices.sync(
      configId,
      item.id,
      item.prices,
      tx
    );
    const addonsRes = await ProductAddons.sync(
      configId,
      item.id,
      item.addons,
      tx
    );
    const relatedRes = await ProductRelated.sync(
      configId,
      item.id,
      item.related,
      tx
    );
    if (pricesRes.changed || addonsRes.changed || relatedRes.changed) {
      changed = true;
    }

    return Result.ok({
      changed,
      dto: toMenuProduct(productRow, {
        prices: pricesRes.rows.map(toMenuProductPrice),
        addons: addonsRes.rows.map(toMenuProductAddon),
        related: relatedRes.rows.map(toMenuProductRelated),
      }),
    });
  }
}
