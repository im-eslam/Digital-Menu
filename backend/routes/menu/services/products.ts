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
  type UpdateMenuProductEntry,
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
  CreateMenuProductPriceInput,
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
  static groupByProduct<TRow extends { productId: number }>(
    rows: readonly TRow[]
  ): Map<number, TRow[]>;
  static groupByProduct<TRow extends { productId: number }, TDto>(
    rows: readonly TRow[],
    mapRow: (row: TRow) => TDto
  ): Map<number, TDto[]>;
  static groupByProduct<TRow extends { productId: number }, TDto = TRow>(
    rows: readonly TRow[],
    mapRow?: (row: TRow) => TDto
  ): Map<number, (TRow | TDto)[]> {
    const grouped = new Map<number, (TRow | TDto)[]>();
    for (const row of rows) {
      const item = mapRow ? mapRow(row) : row;
      const list = grouped.get(row.productId);
      if (list) {
        list.push(item);
      } else {
        grouped.set(row.productId, [item]);
      }
    }
    return grouped;
  }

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
}

class ProductPrices {
  static async validateIds(
    configId: number,
    checks: readonly { productId: number; priceIds: readonly number[] }[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const nonEmpty = checks.filter((entry) => entry.priceIds.length > 0);
    if (nonEmpty.length === 0) return Result.ok();

    const rows = await ProductPrices.list(
      configId,
      nonEmpty.map((entry) => entry.productId),
      tx
    );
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

  static diff(
    currentRows: readonly MenuProductPrice[],
    entries: readonly {
      productId: number;
      prices: readonly SyncMenuProductPriceInput[] | undefined;
    }[]
  ) {
    const currentByProduct = ProductAssembler.groupByProduct(currentRows);
    const toDelete: { productId: number; ids: number[] }[] = [];
    const toUpdate: {
      productId: number;
      entries: UpdateMenuProductPriceEntry[];
    }[] = [];
    const toCreate: {
      productId: number;
      prices: (CreateMenuProductPriceInput & { sortOrder: number })[];
    }[] = [];

    for (const { productId, prices } of entries) {
      if (prices === undefined) continue;
      const current = currentByProduct.get(productId) ?? [];
      const currentById = new Map(current.map((row) => [row.id, row]));
      const keptIds = new Set(
        prices
          .map((item) => item.id)
          .filter((id): id is number => id !== undefined)
      );

      const deleteIds = current
        .filter((row) => !keptIds.has(row.id))
        .map((row) => row.id);
      const updateEntries: UpdateMenuProductPriceEntry[] = [];
      const createItems: (CreateMenuProductPriceInput & {
        sortOrder: number;
      })[] = [];

      prices.forEach((item, sortOrder) => {
        if (item.id !== undefined) {
          const patch = ProductPrices.buildPatch(
            currentById.get(item.id)!,
            item,
            sortOrder
          );
          if (Object.keys(patch).length > 0) {
            updateEntries.push({ id: item.id, patch });
          }
        } else {
          createItems.push({
            nameEn: item.nameEn,
            nameAr: item.nameAr,
            price: item.price,
            discount: item.discount,
            sortOrder,
          });
        }
      });

      if (deleteIds.length > 0) toDelete.push({ productId, ids: deleteIds });
      if (updateEntries.length > 0) {
        toUpdate.push({ productId, entries: updateEntries });
      }
      if (createItems.length > 0) {
        toCreate.push({ productId, prices: createItems });
      }
    }

    const hasChanges =
      toDelete.length > 0 || toUpdate.length > 0 || toCreate.length > 0;
    return { toDelete, toUpdate, toCreate, hasChanges };
  }

  static async list(
    configId: number,
    productIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<MenuProductPrice[]> {
    if (productIds.length === 0) return [];
    return productIds.length === 1
      ? MenuProductPriceRepository.listByProduct(productIds[0], executor)
      : MenuProductPriceRepository.list(configId, executor);
  }

  static async create(
    configId: number,
    productId: number,
    prices: readonly (CreateMenuProductPriceInput & { sortOrder?: number })[],
    tx: DbExecutor
  ): Promise<MenuProductPrice[]> {
    return ProductPrices.createMany(configId, [{ productId, prices }], tx);
  }

  static async createMany(
    configId: number,
    entries: readonly {
      productId: number;
      prices: readonly (CreateMenuProductPriceInput & { sortOrder?: number })[];
    }[],
    tx: DbExecutor
  ): Promise<MenuProductPrice[]> {
    const values: InsertMenuProductPriceValues[] = [];
    for (const { productId, prices } of entries) {
      prices.forEach((price, index) => {
        values.push({
          configId,
          productId,
          nameEn: price.nameEn,
          nameAr: price.nameAr,
          price: price.price,
          discount: price.discount,
          sortOrder: price.sortOrder ?? index,
        });
      });
    }

    return MenuProductPriceRepository.insertMany(values, tx);
  }

  static async update(
    productId: number,
    entries: readonly UpdateMenuProductPriceEntry[],
    tx: DbExecutor
  ): Promise<MenuProductPrice[]> {
    return MenuProductPriceRepository.updateMany(productId, entries, tx);
  }

  static async updateMany(
    entries: readonly {
      productId: number;
      entries: readonly UpdateMenuProductPriceEntry[];
    }[],
    tx: DbExecutor
  ): Promise<MenuProductPrice[]> {
    const updated: MenuProductPrice[] = [];
    for (const { productId, entries: patchEntries } of entries) {
      const rows = await ProductPrices.update(productId, patchEntries, tx);
      updated.push(...rows);
    }
    return updated;
  }

  static async delete(
    productId: number,
    ids: readonly number[],
    tx: DbExecutor
  ): Promise<number> {
    return MenuProductPriceRepository.deleteMany(productId, ids, tx);
  }

  static async deleteMany(
    entries: readonly { productId: number; ids: readonly number[] }[],
    tx: DbExecutor
  ): Promise<number> {
    let deleted = 0;
    for (const { productId, ids } of entries) {
      deleted += await ProductPrices.delete(productId, ids, tx);
    }
    return deleted;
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

  static diff(
    currentRows: readonly MenuProductAddon[],
    entries: readonly {
      productId: number;
      addons: readonly MenuProductAddonInput[] | undefined;
    }[]
  ) {
    const currentByProduct = ProductAssembler.groupByProduct(currentRows);
    const toDelete: { productId: number; addonIds: number[] }[] = [];
    const toUpdate: {
      productId: number;
      entries: UpdateMenuProductAddonEntry[];
    }[] = [];
    const toCreate: {
      productId: number;
      addons: (MenuProductAddonInput & { sortOrder: number })[];
    }[] = [];

    for (const { productId, addons } of entries) {
      if (addons === undefined) continue;
      const current = currentByProduct.get(productId) ?? [];
      const currentByAddonId = new Map(
        current.map((row) => [row.addonId, row])
      );
      const nextIds = new Set(addons.map((item) => item.addonId));

      const deleteAddonIds = current
        .filter((row) => !nextIds.has(row.addonId))
        .map((row) => row.addonId);
      const updateEntries: UpdateMenuProductAddonEntry[] = [];
      const createItems: (MenuProductAddonInput & { sortOrder: number })[] = [];

      addons.forEach((item, sortOrder) => {
        const prev = currentByAddonId.get(item.addonId);
        if (prev) {
          const patch = ProductAddons.buildPatch(prev, item, sortOrder);
          if (Object.keys(patch).length > 0) {
            updateEntries.push({ addonId: item.addonId, patch });
          }
        } else {
          createItems.push({
            addonId: item.addonId,
            isBaristaWay: item.isBaristaWay,
            sortOrder,
          });
        }
      });

      if (deleteAddonIds.length > 0) {
        toDelete.push({ productId, addonIds: deleteAddonIds });
      }
      if (updateEntries.length > 0) {
        toUpdate.push({ productId, entries: updateEntries });
      }
      if (createItems.length > 0) {
        toCreate.push({ productId, addons: createItems });
      }
    }

    const hasChanges =
      toDelete.length > 0 || toUpdate.length > 0 || toCreate.length > 0;
    return { toDelete, toUpdate, toCreate, hasChanges };
  }

  static async list(
    configId: number,
    productIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<MenuProductAddon[]> {
    if (productIds.length === 0) return [];
    return productIds.length === 1
      ? MenuProductAddonRepository.listByProduct(productIds[0], executor)
      : MenuProductAddonRepository.list(configId, executor);
  }

  static async create(
    configId: number,
    productId: number,
    addons: readonly (MenuProductAddonInput & { sortOrder?: number })[],
    tx: DbExecutor
  ): Promise<MenuProductAddon[]> {
    return ProductAddons.createMany(configId, [{ productId, addons }], tx);
  }

  static async createMany(
    configId: number,
    entries: readonly {
      productId: number;
      addons: readonly (MenuProductAddonInput & { sortOrder?: number })[];
    }[],
    tx: DbExecutor
  ): Promise<MenuProductAddon[]> {
    const values: InsertMenuProductAddonValues[] = [];
    for (const { productId, addons } of entries) {
      addons.forEach((addon, index) => {
        values.push({
          configId,
          productId,
          addonId: addon.addonId,
          isBaristaWay: addon.isBaristaWay,
          sortOrder: addon.sortOrder ?? index,
        });
      });
    }

    return MenuProductAddonRepository.insertMany(values, tx);
  }

  static async update(
    productId: number,
    entries: readonly UpdateMenuProductAddonEntry[],
    tx: DbExecutor
  ): Promise<MenuProductAddon[]> {
    return MenuProductAddonRepository.updateMany(productId, entries, tx);
  }

  static async updateMany(
    entries: readonly {
      productId: number;
      entries: readonly UpdateMenuProductAddonEntry[];
    }[],
    tx: DbExecutor
  ): Promise<MenuProductAddon[]> {
    const updated: MenuProductAddon[] = [];
    for (const { productId, entries: patchEntries } of entries) {
      const rows = await ProductAddons.update(productId, patchEntries, tx);
      updated.push(...rows);
    }
    return updated;
  }

  static async delete(
    productId: number,
    addonIds: readonly number[],
    tx: DbExecutor
  ): Promise<number> {
    return MenuProductAddonRepository.deleteMany(productId, addonIds, tx);
  }

  static async deleteMany(
    entries: readonly { productId: number; addonIds: readonly number[] }[],
    tx: DbExecutor
  ): Promise<number> {
    let deleted = 0;
    for (const { productId, addonIds } of entries) {
      deleted += await ProductAddons.delete(productId, addonIds, tx);
    }
    return deleted;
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

  static diff(
    currentRows: readonly MenuProductRelated[],
    entries: readonly {
      productId: number;
      relatedIds: readonly number[] | undefined;
    }[]
  ) {
    const currentByProduct = ProductAssembler.groupByProduct(currentRows);
    const toDelete: { productId: number; relatedIds: number[] }[] = [];
    const toUpdate: {
      productId: number;
      orderedIds: readonly number[];
      entries: UpdateMenuProductRelatedEntry[];
    }[] = [];
    const toCreate: {
      productId: number;
      items: { relatedProductId: number; sortOrder: number }[];
    }[] = [];

    for (const { productId, relatedIds } of entries) {
      if (relatedIds === undefined) continue;
      const current = currentByProduct.get(productId) ?? [];
      const currentByTargetId = new Map(
        current.map((row) => [row.relatedProductId, row])
      );
      const nextSet = new Set(relatedIds);

      const deleteRelatedIds = current
        .filter((row) => !nextSet.has(row.relatedProductId))
        .map((row) => row.relatedProductId);
      const updateEntries: UpdateMenuProductRelatedEntry[] = [];
      const createItems: { relatedProductId: number; sortOrder: number }[] = [];

      relatedIds.forEach((relatedProductId, sortOrder) => {
        const prev = currentByTargetId.get(relatedProductId);
        if (prev) {
          if (sortOrder !== prev.sortOrder) {
            updateEntries.push({ relatedProductId, patch: { sortOrder } });
          }
        } else {
          createItems.push({ relatedProductId, sortOrder });
        }
      });

      if (deleteRelatedIds.length > 0) {
        toDelete.push({ productId, relatedIds: deleteRelatedIds });
      }
      if (updateEntries.length > 0) {
        toUpdate.push({
          productId,
          orderedIds: relatedIds,
          entries: updateEntries,
        });
      }
      if (createItems.length > 0) {
        toCreate.push({ productId, items: createItems });
      }
    }

    const hasChanges =
      toDelete.length > 0 || toUpdate.length > 0 || toCreate.length > 0;
    return { toDelete, toUpdate, toCreate, hasChanges };
  }

  static async list(
    configId: number,
    productIds: readonly number[],
    executor: DbExecutor = db
  ): Promise<MenuProductRelated[]> {
    if (productIds.length === 0) return [];
    return productIds.length === 1
      ? MenuProductRelatedRepository.listByProduct(productIds[0], executor)
      : MenuProductRelatedRepository.list(configId, executor);
  }

  static async create(
    configId: number,
    productId: number,
    items: readonly { relatedProductId: number; sortOrder?: number }[],
    tx: DbExecutor
  ): Promise<MenuProductRelated[]> {
    return ProductRelated.createMany(configId, [{ productId, items }], tx);
  }

  static async createMany(
    configId: number,
    entries: readonly {
      productId: number;
      items: readonly { relatedProductId: number; sortOrder?: number }[];
    }[],
    tx: DbExecutor
  ): Promise<MenuProductRelated[]> {
    const values: InsertMenuProductRelatedValues[] = [];
    for (const { productId, items } of entries) {
      items.forEach((item, index) => {
        values.push({
          configId,
          productId,
          relatedProductId: item.relatedProductId,
          sortOrder: item.sortOrder ?? index,
        });
      });
    }

    return MenuProductRelatedRepository.insertMany(values, tx);
  }

  static async update(
    productId: number,
    orderedIds: readonly number[],
    entries: readonly UpdateMenuProductRelatedEntry[],
    tx: DbExecutor
  ): Promise<void> {
    if (entries.length === 0) return;
    if (entries.length === 1) {
      await MenuProductRelatedRepository.update(
        productId,
        entries[0].relatedProductId,
        entries[0].patch,
        tx
      );
      return;
    }
    await MenuProductRelatedRepository.reorder(productId, orderedIds, tx);
  }

  static async updateMany(
    entries: readonly {
      productId: number;
      orderedIds: readonly number[];
      entries: readonly UpdateMenuProductRelatedEntry[];
    }[],
    tx: DbExecutor
  ): Promise<void> {
    for (const { productId, orderedIds, entries: patchEntries } of entries) {
      await ProductRelated.update(productId, orderedIds, patchEntries, tx);
    }
  }

  static async delete(
    productId: number,
    relatedIds: readonly number[],
    tx: DbExecutor
  ): Promise<number> {
    return MenuProductRelatedRepository.deleteMany(productId, relatedIds, tx);
  }

  static async deleteMany(
    entries: readonly { productId: number; relatedIds: readonly number[] }[],
    tx: DbExecutor
  ): Promise<number> {
    let deleted = 0;
    for (const { productId, relatedIds } of entries) {
      deleted += await ProductRelated.delete(productId, relatedIds, tx);
    }
    return deleted;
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

      const nextSortByCategory = await MenuProductService.loadNextSortOrders(
        configId,
        input.items.map((item) => item.categoryId),
        null,
        tx
      );
      const productValues: InsertMenuProductValues[] = input.items.map(
        (item) => {
          const sortOrder = nextSortByCategory.get(item.categoryId) ?? 0;
          nextSortByCategory.set(item.categoryId, sortOrder + 1);
          return {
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
          };
        }
      );

      const createdProducts = await MenuProductRepository.insertMany(
        productValues,
        tx
      );
      const prices = await ProductPrices.createMany(
        configId,
        createdProducts.map((row, i) => ({
          productId: row.id,
          prices: input.items[i].prices,
        })),
        tx
      );
      const addons = await ProductAddons.createMany(
        configId,
        createdProducts.map((row, i) => ({
          productId: row.id,
          addons: input.items[i].addons,
        })),
        tx
      );
      const related = await ProductRelated.createMany(
        configId,
        createdProducts.map((row, i) => ({
          productId: row.id,
          items: input.items[i].related.map((relatedProductId) => ({
            relatedProductId,
          })),
        })),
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

      const movedCategoryIds = input.items
        .filter((item) => {
          const current = existing.value.byId.get(item.id)!;
          return (
            item.categoryId !== undefined &&
            item.categoryId !== current.categoryId
          );
        })
        .map((item) => item.categoryId!);
      const nextSortByCategory = await MenuProductService.loadNextSortOrders(
        configId,
        movedCategoryIds,
        existing.value.allRows,
        tx
      );

      const scalarEntries: UpdateMenuProductEntry[] = [];
      for (const item of input.items) {
        const current = existing.value.byId.get(item.id)!;
        const patch = MenuProductService.buildScalarPatch(current, item);
        if (
          item.categoryId !== undefined &&
          item.categoryId !== current.categoryId
        ) {
          const sortOrder = nextSortByCategory.get(item.categoryId) ?? 0;
          nextSortByCategory.set(item.categoryId, sortOrder + 1);
          patch.categoryId = item.categoryId;
          patch.sortOrder = sortOrder;
        }
        if (Object.keys(patch).length > 0) {
          scalarEntries.push({ id: item.id, patch });
        }
      }

      const updatedById = new Map<number, MenuProduct>();
      if (scalarEntries.length > 0) {
        const updatedRows = await MenuProductRepository.updateMany(
          configId,
          scalarEntries,
          tx
        );
        for (const row of updatedRows) updatedById.set(row.id, row);
        for (const entry of scalarEntries) {
          if (!updatedById.has(entry.id)) {
            return Result.fail(
              MenuProductErrors.ProductNotFound,
              `product ${entry.id} vanished before update for configId=${configId}`
            );
          }
        }
      }

      const finalProducts = input.items.map(
        (item) => updatedById.get(item.id) ?? existing.value.byId.get(item.id)!
      );

      const prices = await MenuProductService.applyPriceUpdates(
        configId,
        input.items.map((item) => ({
          productId: item.id,
          prices: item.prices,
        })),
        tx
      );
      const addons = await MenuProductService.applyAddonUpdates(
        configId,
        input.items.map((item) => ({
          productId: item.id,
          addons: item.addons,
        })),
        tx
      );
      const related = await MenuProductService.applyRelatedUpdates(
        configId,
        input.items.map((item) => ({
          productId: item.id,
          relatedIds: item.related,
        })),
        tx
      );

      if (
        scalarEntries.length > 0 ||
        prices.changed ||
        addons.changed ||
        related.changed
      ) {
        await MenuConfigRepository.touch(configId, tx);
      }

      return Result.ok(
        ProductAssembler.assemble(
          finalProducts,
          prices.rows,
          addons.rows,
          related.rows
        )
      );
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

  private static async applyPriceUpdates(
    configId: number,
    entries: readonly {
      productId: number;
      prices: readonly SyncMenuProductPriceInput[] | undefined;
    }[],
    tx: DbExecutor
  ): Promise<{ rows: MenuProductPrice[]; changed: boolean }> {
    const productIds = entries.map((entry) => entry.productId);
    const current = await ProductPrices.list(configId, productIds, tx);
    const plan = ProductPrices.diff(current, entries);
    if (!plan.hasChanges) return { rows: current, changed: false };

    // Delete before update/create so switching to or replacing a single unlabeled price never hits ix_menu_product_prices_single_unlabeled
    await ProductPrices.deleteMany(plan.toDelete, tx);
    await ProductPrices.updateMany(plan.toUpdate, tx);
    await ProductPrices.createMany(configId, plan.toCreate, tx);

    const rows = await ProductPrices.list(configId, productIds, tx);
    return { rows, changed: true };
  }

  private static async applyAddonUpdates(
    configId: number,
    entries: readonly {
      productId: number;
      addons: readonly MenuProductAddonInput[] | undefined;
    }[],
    tx: DbExecutor
  ): Promise<{ rows: MenuProductAddon[]; changed: boolean }> {
    const productIds = entries.map((entry) => entry.productId);
    const current = await ProductAddons.list(configId, productIds, tx);
    const plan = ProductAddons.diff(current, entries);
    if (!plan.hasChanges) return { rows: current, changed: false };

    await ProductAddons.deleteMany(plan.toDelete, tx);
    await ProductAddons.updateMany(plan.toUpdate, tx);
    await ProductAddons.createMany(configId, plan.toCreate, tx);

    const rows = await ProductAddons.list(configId, productIds, tx);
    return { rows, changed: true };
  }

  private static async applyRelatedUpdates(
    configId: number,
    entries: readonly {
      productId: number;
      relatedIds: readonly number[] | undefined;
    }[],
    tx: DbExecutor
  ): Promise<{ rows: MenuProductRelated[]; changed: boolean }> {
    const productIds = entries.map((entry) => entry.productId);
    const current = await ProductRelated.list(configId, productIds, tx);
    const plan = ProductRelated.diff(current, entries);
    if (!plan.hasChanges) return { rows: current, changed: false };

    await ProductRelated.deleteMany(plan.toDelete, tx);
    await ProductRelated.createMany(configId, plan.toCreate, tx);
    await ProductRelated.updateMany(plan.toUpdate, tx);

    const rows = await ProductRelated.list(configId, productIds, tx);
    return { rows, changed: true };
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

  private static async loadNextSortOrders(
    configId: number,
    categoryIds: readonly (number | null)[],
    preloadedRows: readonly MenuProduct[] | null,
    tx: DbExecutor
  ): Promise<Map<number | null, number>> {
    const uniqueCategories = [...new Set(categoryIds)];
    const nextSortByCategory = new Map<number | null, number>();
    if (uniqueCategories.length === 0) return nextSortByCategory;

    if (preloadedRows === null && uniqueCategories.length === 1) {
      const next = await MenuProductRepository.nextSortOrder(
        configId,
        uniqueCategories[0],
        tx
      );
      nextSortByCategory.set(uniqueCategories[0], next);
      return nextSortByCategory;
    }

    const rows =
      preloadedRows ?? (await MenuProductRepository.list(configId, tx));
    for (const row of rows) {
      const prev = nextSortByCategory.get(row.categoryId) ?? 0;
      if (row.sortOrder + 1 > prev) {
        nextSortByCategory.set(row.categoryId, row.sortOrder + 1);
      }
    }
    return nextSortByCategory;
  }

  private static async loadExisting(
    configId: number,
    ids: readonly number[],
    tx: DbExecutor
  ): Promise<
    Result<{
      byId: Map<number, MenuProduct>;
      allRows: MenuProduct[] | null;
    }>
  > {
    const byId = new Map<number, MenuProduct>();
    let allRows: MenuProduct[] | null = null;

    if (ids.length === 1) {
      const row = await MenuProductRepository.getById(configId, ids[0], tx);
      if (row) byId.set(row.id, row);
    } else {
      allRows = await MenuProductRepository.list(configId, tx);
      for (const row of allRows) byId.set(row.id, row);
    }

    for (const id of ids) {
      if (!byId.has(id)) {
        return Result.fail(
          MenuProductErrors.ProductNotFound,
          `product ${id} not found for configId=${configId}`
        );
      }
    }

    return Result.ok({ byId, allRows });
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
}
