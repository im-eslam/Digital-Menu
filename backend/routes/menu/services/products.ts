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
      if (list) list.push(item);
      else grouped.set(row.productId, [item]);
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
    const ownerByPriceId = new Map(
      rows
        .filter((row) => row.configId === configId)
        .map((row) => [row.id, row.productId])
    );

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

  static async sync(
    configId: number,
    entries: readonly {
      productId: number;
      prices: readonly SyncMenuProductPriceInput[] | undefined;
    }[],
    options: { isNew: boolean },
    tx: DbExecutor
  ): Promise<{ rows: MenuProductPrice[]; changed: boolean }> {
    const current = options.isNew
      ? []
      : await ProductPrices.loadCurrent(configId, entries, tx);
    const byProduct = ProductAssembler.groupByProduct(current);

    const toDelete = ProductPrices.collectDeletes(entries, byProduct);
    const toUpdate = ProductPrices.collectUpdates(entries, byProduct);
    const toInsert = ProductPrices.collectInserts(configId, entries);

    if (
      toDelete.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    await ProductPrices.applyDeletes(toDelete, tx);
    await ProductPrices.applyUpdates(toUpdate, tx);
    const inserted = await MenuProductPriceRepository.insertMany(toInsert, tx);

    if (options.isNew) {
      return { rows: inserted, changed: inserted.length > 0 };
    }

    const rows = await ProductPrices.loadCurrent(configId, entries, tx);
    return { rows, changed: true };
  }

  private static loadCurrent(
    configId: number,
    entries: readonly { productId: number }[],
    tx: DbExecutor
  ): Promise<MenuProductPrice[]> {
    if (entries.length === 0) return Promise.resolve([]);
    return entries.length === 1
      ? MenuProductPriceRepository.listByProduct(entries[0].productId, tx)
      : MenuProductPriceRepository.list(configId, tx);
  }

  private static collectDeletes(
    entries: readonly {
      productId: number;
      prices: readonly SyncMenuProductPriceInput[] | undefined;
    }[],
    byProduct: Map<number, MenuProductPrice[]>
  ): { productId: number; ids: number[] }[] {
    const toDelete: { productId: number; ids: number[] }[] = [];
    for (const { productId, prices } of entries) {
      if (prices === undefined) continue;
      const existing = byProduct.get(productId) ?? [];
      const keptIds = new Set(
        prices.map((p) => p.id).filter((id): id is number => id !== undefined)
      );
      const ids = existing
        .filter((row) => !keptIds.has(row.id))
        .map((row) => row.id);
      if (ids.length > 0) toDelete.push({ productId, ids });
    }
    return toDelete;
  }

  private static collectUpdates(
    entries: readonly {
      productId: number;
      prices: readonly SyncMenuProductPriceInput[] | undefined;
    }[],
    byProduct: Map<number, MenuProductPrice[]>
  ): { productId: number; patches: UpdateMenuProductPriceEntry[] }[] {
    const toUpdate: {
      productId: number;
      patches: UpdateMenuProductPriceEntry[];
    }[] = [];
    for (const { productId, prices } of entries) {
      if (prices === undefined) continue;
      const existingById = new Map(
        (byProduct.get(productId) ?? []).map((row) => [row.id, row])
      );
      const patches: UpdateMenuProductPriceEntry[] = [];
      prices.forEach((item, sortOrder) => {
        if (item.id === undefined) return;
        const patch = ProductPrices.buildPatch(
          existingById.get(item.id)!,
          item,
          sortOrder
        );
        if (Object.keys(patch).length > 0) {
          patches.push({ id: item.id, patch });
        }
      });
      if (patches.length > 0) toUpdate.push({ productId, patches });
    }
    return toUpdate;
  }

  private static collectInserts(
    configId: number,
    entries: readonly {
      productId: number;
      prices: readonly SyncMenuProductPriceInput[] | undefined;
    }[]
  ): InsertMenuProductPriceValues[] {
    const toInsert: InsertMenuProductPriceValues[] = [];
    for (const { productId, prices } of entries) {
      if (prices === undefined) continue;
      prices.forEach((item, sortOrder) => {
        if (item.id !== undefined) return;
        toInsert.push({
          configId,
          productId,
          nameEn: item.nameEn,
          nameAr: item.nameAr,
          price: item.price,
          discount: item.discount,
          sortOrder,
        });
      });
    }
    return toInsert;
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

  private static async applyDeletes(
    items: readonly { productId: number; ids: readonly number[] }[],
    tx: DbExecutor
  ): Promise<void> {
    for (const { productId, ids } of items) {
      await MenuProductPriceRepository.deleteMany(productId, ids, tx);
    }
  }

  private static async applyUpdates(
    items: readonly {
      productId: number;
      patches: readonly UpdateMenuProductPriceEntry[];
    }[],
    tx: DbExecutor
  ): Promise<void> {
    for (const { productId, patches } of items) {
      await MenuProductPriceRepository.updateMany(productId, patches, tx);
    }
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

  static async sync(
    configId: number,
    entries: readonly {
      productId: number;
      addons: readonly MenuProductAddonInput[] | undefined;
    }[],
    options: { isNew: boolean },
    tx: DbExecutor
  ): Promise<{ rows: MenuProductAddon[]; changed: boolean }> {
    const current = options.isNew
      ? []
      : await ProductAddons.loadCurrent(configId, entries, tx);
    const byProduct = ProductAssembler.groupByProduct(current);

    const toDelete = ProductAddons.collectDeletes(entries, byProduct);
    const toUpdate = ProductAddons.collectUpdates(entries, byProduct);
    const toInsert = ProductAddons.collectInserts(configId, entries, byProduct);

    if (
      toDelete.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    await ProductAddons.applyDeletes(toDelete, tx);
    await ProductAddons.applyUpdates(toUpdate, tx);
    const inserted = await MenuProductAddonRepository.insertMany(toInsert, tx);

    if (options.isNew) {
      return { rows: inserted, changed: inserted.length > 0 };
    }

    const rows = await ProductAddons.loadCurrent(configId, entries, tx);
    return { rows, changed: true };
  }

  private static loadCurrent(
    configId: number,
    entries: readonly { productId: number }[],
    tx: DbExecutor
  ): Promise<MenuProductAddon[]> {
    if (entries.length === 0) return Promise.resolve([]);
    return entries.length === 1
      ? MenuProductAddonRepository.listByProduct(entries[0].productId, tx)
      : MenuProductAddonRepository.list(configId, tx);
  }

  private static collectDeletes(
    entries: readonly {
      productId: number;
      addons: readonly MenuProductAddonInput[] | undefined;
    }[],
    byProduct: Map<number, MenuProductAddon[]>
  ): { productId: number; addonIds: number[] }[] {
    const toDelete: { productId: number; addonIds: number[] }[] = [];
    for (const { productId, addons } of entries) {
      if (addons === undefined) continue;
      const existing = byProduct.get(productId) ?? [];
      const nextIds = new Set(addons.map((item) => item.addonId));
      const addonIds = existing
        .filter((row) => !nextIds.has(row.addonId))
        .map((row) => row.addonId);
      if (addonIds.length > 0) toDelete.push({ productId, addonIds });
    }
    return toDelete;
  }

  private static collectUpdates(
    entries: readonly {
      productId: number;
      addons: readonly MenuProductAddonInput[] | undefined;
    }[],
    byProduct: Map<number, MenuProductAddon[]>
  ): { productId: number; patches: UpdateMenuProductAddonEntry[] }[] {
    const toUpdate: {
      productId: number;
      patches: UpdateMenuProductAddonEntry[];
    }[] = [];
    for (const { productId, addons } of entries) {
      if (addons === undefined) continue;
      const existingByAddonId = new Map(
        (byProduct.get(productId) ?? []).map((row) => [row.addonId, row])
      );
      const patches: UpdateMenuProductAddonEntry[] = [];
      addons.forEach((item, sortOrder) => {
        const prev = existingByAddonId.get(item.addonId);
        if (!prev) return;
        const patch = ProductAddons.buildPatch(prev, item, sortOrder);
        if (Object.keys(patch).length > 0) {
          patches.push({ addonId: item.addonId, patch });
        }
      });
      if (patches.length > 0) toUpdate.push({ productId, patches });
    }
    return toUpdate;
  }

  private static collectInserts(
    configId: number,
    entries: readonly {
      productId: number;
      addons: readonly MenuProductAddonInput[] | undefined;
    }[],
    byProduct: Map<number, MenuProductAddon[]>
  ): InsertMenuProductAddonValues[] {
    const toInsert: InsertMenuProductAddonValues[] = [];
    for (const { productId, addons } of entries) {
      if (addons === undefined) continue;
      const existingIds = new Set(
        (byProduct.get(productId) ?? []).map((row) => row.addonId)
      );
      addons.forEach((item, sortOrder) => {
        if (existingIds.has(item.addonId)) return;
        toInsert.push({
          configId,
          productId,
          addonId: item.addonId,
          isBaristaWay: item.isBaristaWay,
          sortOrder,
        });
      });
    }
    return toInsert;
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

  private static async applyDeletes(
    items: readonly { productId: number; addonIds: readonly number[] }[],
    tx: DbExecutor
  ): Promise<void> {
    for (const { productId, addonIds } of items) {
      await MenuProductAddonRepository.deleteMany(productId, addonIds, tx);
    }
  }

  private static async applyUpdates(
    items: readonly {
      productId: number;
      patches: readonly UpdateMenuProductAddonEntry[];
    }[],
    tx: DbExecutor
  ): Promise<void> {
    for (const { productId, patches } of items) {
      await MenuProductAddonRepository.updateMany(productId, patches, tx);
    }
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

  static async sync(
    configId: number,
    entries: readonly {
      productId: number;
      relatedIds: readonly number[] | undefined;
    }[],
    options: { isNew: boolean },
    tx: DbExecutor
  ): Promise<{ rows: MenuProductRelated[]; changed: boolean }> {
    const current = options.isNew
      ? []
      : await ProductRelated.loadCurrent(configId, entries, tx);
    const byProduct = ProductAssembler.groupByProduct(current);

    const toDelete = ProductRelated.collectDeletes(entries, byProduct);
    const toInsert = ProductRelated.collectInserts(
      configId,
      entries,
      byProduct
    );
    const toReorder = ProductRelated.collectReorders(entries, byProduct);

    if (
      toDelete.length === 0 &&
      toInsert.length === 0 &&
      toReorder.length === 0
    ) {
      return { rows: current, changed: false };
    }

    await ProductRelated.applyDeletes(toDelete, tx);
    const inserted = await MenuProductRelatedRepository.insertMany(
      toInsert,
      tx
    );
    await ProductRelated.applyReorders(toReorder, tx);

    if (options.isNew) {
      return { rows: inserted, changed: inserted.length > 0 };
    }

    const rows = await ProductRelated.loadCurrent(configId, entries, tx);
    return { rows, changed: true };
  }

  private static loadCurrent(
    configId: number,
    entries: readonly { productId: number }[],
    tx: DbExecutor
  ): Promise<MenuProductRelated[]> {
    if (entries.length === 0) return Promise.resolve([]);
    return entries.length === 1
      ? MenuProductRelatedRepository.listByProduct(entries[0].productId, tx)
      : MenuProductRelatedRepository.list(configId, tx);
  }

  private static collectDeletes(
    entries: readonly {
      productId: number;
      relatedIds: readonly number[] | undefined;
    }[],
    byProduct: Map<number, MenuProductRelated[]>
  ): { productId: number; relatedIds: number[] }[] {
    const toDelete: { productId: number; relatedIds: number[] }[] = [];
    for (const { productId, relatedIds } of entries) {
      if (relatedIds === undefined) continue;
      const existing = byProduct.get(productId) ?? [];
      const nextSet = new Set(relatedIds);
      const removed = existing
        .filter((row) => !nextSet.has(row.relatedProductId))
        .map((row) => row.relatedProductId);
      if (removed.length > 0) toDelete.push({ productId, relatedIds: removed });
    }
    return toDelete;
  }

  private static collectInserts(
    configId: number,
    entries: readonly {
      productId: number;
      relatedIds: readonly number[] | undefined;
    }[],
    byProduct: Map<number, MenuProductRelated[]>
  ): InsertMenuProductRelatedValues[] {
    const toInsert: InsertMenuProductRelatedValues[] = [];
    for (const { productId, relatedIds } of entries) {
      if (relatedIds === undefined) continue;
      const existingIds = new Set(
        (byProduct.get(productId) ?? []).map((row) => row.relatedProductId)
      );
      relatedIds.forEach((relatedProductId, sortOrder) => {
        if (existingIds.has(relatedProductId)) return;
        toInsert.push({ configId, productId, relatedProductId, sortOrder });
      });
    }
    return toInsert;
  }

  private static collectReorders(
    entries: readonly {
      productId: number;
      relatedIds: readonly number[] | undefined;
    }[],
    byProduct: Map<number, MenuProductRelated[]>
  ): {
    productId: number;
    orderedIds: readonly number[];
    patches: UpdateMenuProductRelatedEntry[];
  }[] {
    const toReorder: {
      productId: number;
      orderedIds: readonly number[];
      patches: UpdateMenuProductRelatedEntry[];
    }[] = [];
    for (const { productId, relatedIds } of entries) {
      if (relatedIds === undefined) continue;
      const existingByTarget = new Map(
        (byProduct.get(productId) ?? []).map((row) => [
          row.relatedProductId,
          row,
        ])
      );
      const patches: UpdateMenuProductRelatedEntry[] = [];
      relatedIds.forEach((relatedProductId, sortOrder) => {
        const prev = existingByTarget.get(relatedProductId);
        if (prev && sortOrder !== prev.sortOrder) {
          patches.push({ relatedProductId, patch: { sortOrder } });
        }
      });
      if (patches.length > 0) {
        toReorder.push({ productId, orderedIds: relatedIds, patches });
      }
    }
    return toReorder;
  }

  private static async applyDeletes(
    items: readonly { productId: number; relatedIds: readonly number[] }[],
    tx: DbExecutor
  ): Promise<void> {
    for (const { productId, relatedIds } of items) {
      await MenuProductRelatedRepository.deleteMany(productId, relatedIds, tx);
    }
  }

  private static async applyReorders(
    items: readonly {
      productId: number;
      orderedIds: readonly number[];
      patches: readonly UpdateMenuProductRelatedEntry[];
    }[],
    tx: DbExecutor
  ): Promise<void> {
    for (const { productId, orderedIds, patches } of items) {
      if (patches.length === 1) {
        await MenuProductRelatedRepository.update(
          productId,
          patches[0].relatedProductId,
          patches[0].patch,
          tx
        );
      } else {
        await MenuProductRelatedRepository.reorder(productId, orderedIds, tx);
      }
    }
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
    const product = await MenuProductService.requireProduct(configId, id);
    if (!product.isSuccess) return product;

    return Result.ok(await MenuProductService.assembleOne(product.value));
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
      const refsCheck = await MenuProductService.validateReferences(
        configId,
        {
          categoryIds: input.items.map((item) => item.categoryId),
          addonIds: input.items.flatMap((item) =>
            item.addons.map((a) => a.addonId)
          ),
          relatedIds: input.items.flatMap((item) => item.related),
        },
        tx
      );
      if (!refsCheck.isSuccess) return refsCheck;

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
      const synced = await MenuProductService.syncRelations(
        configId,
        createdProducts.map((row, i) => ({
          productId: row.id,
          prices: input.items[i].prices,
          addons: input.items[i].addons,
          related: input.items[i].related,
        })),
        { isNew: true },
        tx
      );

      await MenuConfigRepository.touch(configId, tx);

      return Result.ok(
        ProductAssembler.assemble(
          createdProducts,
          synced.prices,
          synced.addons,
          synced.related
        )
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
      const ids = input.items.map((item) => item.id);
      const allRows =
        ids.length === 1
          ? null
          : await MenuProductRepository.list(configId, tx);
      const existingById = new Map<number, MenuProduct>();
      if (allRows) {
        for (const row of allRows) existingById.set(row.id, row);
      } else {
        const row = await MenuProductRepository.getById(configId, ids[0], tx);
        if (row) existingById.set(row.id, row);
      }

      for (const id of ids) {
        if (!existingById.has(id)) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${id} not found for configId=${configId}`
          );
        }
      }

      const selfCheck = ProductRelated.validateNoSelf(
        input.items.map((item) => ({
          productId: item.id,
          relatedIds: item.related,
        }))
      );
      if (!selfCheck.isSuccess) return selfCheck;

      const refsCheck = await MenuProductService.validateReferences(
        configId,
        {
          categoryIds: input.items
            .map((item) => item.categoryId)
            .filter((id): id is number | null => id !== undefined),
          addonIds: input.items.flatMap((item) =>
            item.addons ? item.addons.map((a) => a.addonId) : []
          ),
          relatedIds: input.items.flatMap((item) => item.related ?? []),
        },
        tx
      );
      if (!refsCheck.isSuccess) return refsCheck;

      const priceCheck = await ProductPrices.validateIds(
        configId,
        input.items.map((item) => ({
          productId: item.id,
          priceIds: (item.prices ?? [])
            .map((p) => p.id)
            .filter((id): id is number => id !== undefined),
        })),
        tx
      );
      if (!priceCheck.isSuccess) return priceCheck;

      const movedCategoryIds = input.items
        .filter(
          (item) =>
            item.categoryId !== undefined &&
            item.categoryId !== existingById.get(item.id)!.categoryId
        )
        .map((item) => item.categoryId!);
      const nextSortByCategory = await MenuProductService.loadNextSortOrders(
        configId,
        movedCategoryIds,
        allRows,
        tx
      );

      const scalarEntries: UpdateMenuProductEntry[] = [];
      for (const item of input.items) {
        const current = existingById.get(item.id)!;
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
        (item) => updatedById.get(item.id) ?? existingById.get(item.id)!
      );

      const synced = await MenuProductService.syncRelations(
        configId,
        input.items.map((item) => ({
          productId: item.id,
          prices: item.prices,
          addons: item.addons,
          related: item.related,
        })),
        { isNew: false },
        tx
      );

      if (scalarEntries.length > 0 || synced.changed) {
        await MenuConfigRepository.touch(configId, tx);
      }

      return Result.ok(
        ProductAssembler.assemble(
          finalProducts,
          synced.prices,
          synced.addons,
          synced.related
        )
      );
    });
  }

  static async delete(configId: number, id: number): Promise<Result<void>> {
    const deletedImage = await db.transaction(
      async (tx): Promise<Result<string | null>> => {
        const current = await MenuProductService.requireProduct(
          configId,
          id,
          tx
        );
        if (!current.isSuccess) return current;

        await MenuProductRepository.delete(configId, id, tx);
        await MenuConfigRepository.touch(configId, tx);
        return Result.ok(current.value.image);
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
        if (count > 0) await MenuConfigRepository.touch(configId, tx);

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
      if (alreadyOrdered) return Result.ok();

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
    const existing = await MenuProductService.requireProduct(configId, id);
    if (!existing.isSuccess) return existing;

    const uploaded = await ProductImages.upload(clientId, id, file);

    let saved: Result<{ row: MenuProduct; previousUrl: string | null }>;
    try {
      saved = await db.transaction(async (tx) => {
        const current = await MenuProductService.requireProduct(
          configId,
          id,
          tx
        );
        if (!current.isSuccess) return current;

        const updated = await MenuProductRepository.update(
          configId,
          id,
          { image: uploaded.url },
          tx
        );
        if (!updated) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${id} vanished during image update for configId=${configId}`
          );
        }

        await MenuConfigRepository.touch(configId, tx);
        return Result.ok({ row: updated, previousUrl: current.value.image });
      });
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

    return Result.ok(await MenuProductService.assembleOne(saved.value.row));
  }

  static async deleteImage(
    configId: number,
    id: number
  ): Promise<Result<void>> {
    const deletedImage = await db.transaction(
      async (tx): Promise<Result<string | null>> => {
        const current = await MenuProductService.requireProduct(
          configId,
          id,
          tx
        );
        if (!current.isSuccess) return current;

        if (current.value.image === null) return Result.ok(null);

        await MenuProductRepository.update(configId, id, { image: null }, tx);
        await MenuConfigRepository.touch(configId, tx);
        return Result.ok(current.value.image);
      }
    );

    if (!deletedImage.isSuccess) return deletedImage;

    await ProductImages.deleteByUrl(deletedImage.value);
    return Result.ok();
  }

  private static async requireProduct(
    configId: number,
    id: number,
    executor: DbExecutor = db
  ): Promise<Result<MenuProduct>> {
    const row = await MenuProductRepository.getById(configId, id, executor);
    if (!row) {
      return Result.fail(
        MenuProductErrors.ProductNotFound,
        `product ${id} not found for configId=${configId}`
      );
    }
    return Result.ok(row);
  }

  private static async assembleOne(row: MenuProduct): Promise<MenuProductDto> {
    const [prices, addons, related] = await Promise.all([
      MenuProductPriceRepository.listByProduct(row.id),
      MenuProductAddonRepository.listByProduct(row.id),
      MenuProductRelatedRepository.listByProduct(row.id),
    ]);

    return ProductAssembler.assemble([row], prices, addons, related)[0];
  }

  private static async validateReferences(
    configId: number,
    refs: {
      categoryIds: readonly (number | null)[];
      addonIds: readonly number[];
      relatedIds: readonly number[];
    },
    tx: DbExecutor
  ): Promise<Result<void>> {
    const categoryCheck = await MenuProductService.validateCategories(
      configId,
      refs.categoryIds,
      tx
    );
    if (!categoryCheck.isSuccess) return categoryCheck;

    const addonCheck = await ProductAddons.validateOwnership(
      configId,
      refs.addonIds,
      tx
    );
    if (!addonCheck.isSuccess) return addonCheck;

    return ProductRelated.validateTargets(configId, refs.relatedIds, tx);
  }

  private static async syncRelations(
    configId: number,
    entries: readonly {
      productId: number;
      prices: readonly SyncMenuProductPriceInput[] | undefined;
      addons: readonly MenuProductAddonInput[] | undefined;
      related: readonly number[] | undefined;
    }[],
    options: { isNew: boolean },
    tx: DbExecutor
  ): Promise<{
    prices: MenuProductPrice[];
    addons: MenuProductAddon[];
    related: MenuProductRelated[];
    changed: boolean;
  }> {
    const prices = await ProductPrices.sync(
      configId,
      entries.map((entry) => ({
        productId: entry.productId,
        prices: entry.prices,
      })),
      options,
      tx
    );
    const addons = await ProductAddons.sync(
      configId,
      entries.map((entry) => ({
        productId: entry.productId,
        addons: entry.addons,
      })),
      options,
      tx
    );
    const related = await ProductRelated.sync(
      configId,
      entries.map((entry) => ({
        productId: entry.productId,
        relatedIds: entry.related,
      })),
      options,
      tx
    );

    return {
      prices: prices.rows,
      addons: addons.rows,
      related: related.rows,
      changed: prices.changed || addons.changed || related.changed,
    };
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
