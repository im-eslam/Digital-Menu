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

  static async createMany(
    configId: number,
    entries: readonly {
      productId: number;
      prices: readonly CreateMenuProductPriceInput[];
    }[],
    tx: DbExecutor
  ): Promise<MenuProductPrice[]> {
    const values: InsertMenuProductPriceValues[] = [];
    for (const { productId, prices } of entries) {
      prices.forEach((price, sortOrder) => {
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

  static async updateMany(
    configId: number,
    entries: readonly {
      productId: number;
      prices: readonly SyncMenuProductPriceInput[] | undefined;
    }[],
    tx: DbExecutor
  ): Promise<{ rows: MenuProductPrice[]; changed: boolean }> {
    const current =
      entries.length === 1
        ? await MenuProductPriceRepository.listByProduct(
            entries[0].productId,
            tx
          )
        : await MenuProductPriceRepository.list(configId, tx);
    const byProduct = ProductAssembler.groupByProduct(current);

    const toDelete: { productId: number; ids: number[] }[] = [];
    const toUpdate: {
      productId: number;
      patches: UpdateMenuProductPriceEntry[];
    }[] = [];
    const toInsert: InsertMenuProductPriceValues[] = [];

    for (const { productId, prices } of entries) {
      if (prices === undefined) continue;
      const existing = byProduct.get(productId) ?? [];
      const existingById = new Map(existing.map((row) => [row.id, row]));
      const keptIds = new Set(
        prices.map((p) => p.id).filter((id): id is number => id !== undefined)
      );

      const deleteIds = existing
        .filter((row) => !keptIds.has(row.id))
        .map((row) => row.id);
      if (deleteIds.length > 0) toDelete.push({ productId, ids: deleteIds });

      const patches: UpdateMenuProductPriceEntry[] = [];
      prices.forEach((item, sortOrder) => {
        if (item.id !== undefined) {
          const patch = ProductPrices.buildPatch(
            existingById.get(item.id)!,
            item,
            sortOrder
          );
          if (Object.keys(patch).length > 0)
            patches.push({ id: item.id, patch });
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
      if (patches.length > 0) toUpdate.push({ productId, patches });
    }

    if (
      toDelete.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    for (const { productId, ids } of toDelete) {
      await MenuProductPriceRepository.deleteMany(productId, ids, tx);
    }
    for (const { productId, patches } of toUpdate) {
      await MenuProductPriceRepository.updateMany(productId, patches, tx);
    }
    if (toInsert.length > 0) {
      await MenuProductPriceRepository.insertMany(toInsert, tx);
    }

    const rows =
      entries.length === 1
        ? await MenuProductPriceRepository.listByProduct(
            entries[0].productId,
            tx
          )
        : await MenuProductPriceRepository.list(configId, tx);
    return { rows, changed: true };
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

  static async createMany(
    configId: number,
    entries: readonly {
      productId: number;
      addons: readonly MenuProductAddonInput[];
    }[],
    tx: DbExecutor
  ): Promise<MenuProductAddon[]> {
    const values: InsertMenuProductAddonValues[] = [];
    for (const { productId, addons } of entries) {
      addons.forEach((addon, sortOrder) => {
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

  static async updateMany(
    configId: number,
    entries: readonly {
      productId: number;
      addons: readonly MenuProductAddonInput[] | undefined;
    }[],
    tx: DbExecutor
  ): Promise<{ rows: MenuProductAddon[]; changed: boolean }> {
    const current =
      entries.length === 1
        ? await MenuProductAddonRepository.listByProduct(
            entries[0].productId,
            tx
          )
        : await MenuProductAddonRepository.list(configId, tx);
    const byProduct = ProductAssembler.groupByProduct(current);

    const toDelete: { productId: number; addonIds: number[] }[] = [];
    const toUpdate: {
      productId: number;
      patches: UpdateMenuProductAddonEntry[];
    }[] = [];
    const toInsert: InsertMenuProductAddonValues[] = [];

    for (const { productId, addons } of entries) {
      if (addons === undefined) continue;
      const existing = byProduct.get(productId) ?? [];
      const existingByAddonId = new Map(
        existing.map((row) => [row.addonId, row])
      );
      const nextIds = new Set(addons.map((item) => item.addonId));

      const deleteAddonIds = existing
        .filter((row) => !nextIds.has(row.addonId))
        .map((row) => row.addonId);
      if (deleteAddonIds.length > 0) {
        toDelete.push({ productId, addonIds: deleteAddonIds });
      }

      const patches: UpdateMenuProductAddonEntry[] = [];
      addons.forEach((item, sortOrder) => {
        const prev = existingByAddonId.get(item.addonId);
        if (prev) {
          const patch: UpdateMenuProductAddonPatch = {};
          if (item.isBaristaWay !== prev.isBaristaWay) {
            patch.isBaristaWay = item.isBaristaWay;
          }
          if (sortOrder !== prev.sortOrder) patch.sortOrder = sortOrder;
          if (Object.keys(patch).length > 0) {
            patches.push({ addonId: item.addonId, patch });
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
      if (patches.length > 0) toUpdate.push({ productId, patches });
    }

    if (
      toDelete.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    for (const { productId, addonIds } of toDelete) {
      await MenuProductAddonRepository.deleteMany(productId, addonIds, tx);
    }
    for (const { productId, patches } of toUpdate) {
      await MenuProductAddonRepository.updateMany(productId, patches, tx);
    }
    if (toInsert.length > 0) {
      await MenuProductAddonRepository.insertMany(toInsert, tx);
    }

    const rows =
      entries.length === 1
        ? await MenuProductAddonRepository.listByProduct(
            entries[0].productId,
            tx
          )
        : await MenuProductAddonRepository.list(configId, tx);
    return { rows, changed: true };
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

  static async createMany(
    configId: number,
    entries: readonly {
      productId: number;
      relatedIds: readonly number[];
    }[],
    tx: DbExecutor
  ): Promise<MenuProductRelated[]> {
    const values: InsertMenuProductRelatedValues[] = [];
    for (const { productId, relatedIds } of entries) {
      relatedIds.forEach((relatedProductId, sortOrder) => {
        values.push({ configId, productId, relatedProductId, sortOrder });
      });
    }
    return MenuProductRelatedRepository.insertMany(values, tx);
  }

  static async updateMany(
    configId: number,
    entries: readonly {
      productId: number;
      relatedIds: readonly number[] | undefined;
    }[],
    tx: DbExecutor
  ): Promise<{ rows: MenuProductRelated[]; changed: boolean }> {
    const current =
      entries.length === 1
        ? await MenuProductRelatedRepository.listByProduct(
            entries[0].productId,
            tx
          )
        : await MenuProductRelatedRepository.list(configId, tx);
    const byProduct = ProductAssembler.groupByProduct(current);

    const toDelete: { productId: number; relatedIds: number[] }[] = [];
    const toReorder: {
      productId: number;
      orderedIds: readonly number[];
      patches: UpdateMenuProductRelatedEntry[];
    }[] = [];
    const toInsert: InsertMenuProductRelatedValues[] = [];

    for (const { productId, relatedIds } of entries) {
      if (relatedIds === undefined) continue;
      const existing = byProduct.get(productId) ?? [];
      const existingByTarget = new Map(
        existing.map((row) => [row.relatedProductId, row])
      );
      const nextSet = new Set(relatedIds);

      const deleteRelatedIds = existing
        .filter((row) => !nextSet.has(row.relatedProductId))
        .map((row) => row.relatedProductId);
      if (deleteRelatedIds.length > 0) {
        toDelete.push({ productId, relatedIds: deleteRelatedIds });
      }

      const patches: UpdateMenuProductRelatedEntry[] = [];
      relatedIds.forEach((relatedProductId, sortOrder) => {
        const prev = existingByTarget.get(relatedProductId);
        if (prev) {
          if (sortOrder !== prev.sortOrder) {
            patches.push({ relatedProductId, patch: { sortOrder } });
          }
        } else {
          toInsert.push({ configId, productId, relatedProductId, sortOrder });
        }
      });
      if (patches.length > 0) {
        toReorder.push({ productId, orderedIds: relatedIds, patches });
      }
    }

    if (
      toDelete.length === 0 &&
      toReorder.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    for (const { productId, relatedIds } of toDelete) {
      await MenuProductRelatedRepository.deleteMany(productId, relatedIds, tx);
    }
    if (toInsert.length > 0) {
      await MenuProductRelatedRepository.insertMany(toInsert, tx);
    }
    for (const { productId, orderedIds, patches } of toReorder) {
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

    const rows =
      entries.length === 1
        ? await MenuProductRelatedRepository.listByProduct(
            entries[0].productId,
            tx
          )
        : await MenuProductRelatedRepository.list(configId, tx);
    return { rows, changed: true };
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
    const row = await MenuProductRepository.getById(configId, id);
    if (!row) {
      return Result.fail(
        MenuProductErrors.ProductNotFound,
        `product ${id} not found for configId=${configId}`
      );
    }

    const [prices, addons, related] = await Promise.all([
      MenuProductPriceRepository.listByProduct(row.id),
      MenuProductAddonRepository.listByProduct(row.id),
      MenuProductRelatedRepository.listByProduct(row.id),
    ]);

    return Result.ok(
      ProductAssembler.assemble([row], prices, addons, related)[0]
    );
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
      const categoryCheck = await MenuProductService.validateCategories(
        configId,
        input.items.map((item) => item.categoryId),
        tx
      );
      if (!categoryCheck.isSuccess) return categoryCheck;

      const addonCheck = await ProductAddons.validateOwnership(
        configId,
        input.items.flatMap((item) => item.addons.map((a) => a.addonId)),
        tx
      );
      if (!addonCheck.isSuccess) return addonCheck;

      const relatedCheck = await ProductRelated.validateTargets(
        configId,
        input.items.flatMap((item) => item.related),
        tx
      );
      if (!relatedCheck.isSuccess) return relatedCheck;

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
          relatedIds: input.items[i].related,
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

      const categoryCheck = await MenuProductService.validateCategories(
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
          item.addons ? item.addons.map((a) => a.addonId) : []
        ),
        tx
      );
      if (!addonCheck.isSuccess) return addonCheck;

      const relatedCheck = await ProductRelated.validateTargets(
        configId,
        input.items.flatMap((item) => item.related ?? []),
        tx
      );
      if (!relatedCheck.isSuccess) return relatedCheck;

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

      const prices = await ProductPrices.updateMany(
        configId,
        input.items.map((item) => ({
          productId: item.id,
          prices: item.prices,
        })),
        tx
      );
      const addons = await ProductAddons.updateMany(
        configId,
        input.items.map((item) => ({
          productId: item.id,
          addons: item.addons,
        })),
        tx
      );
      const related = await ProductRelated.updateMany(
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
    const existing = await MenuProductRepository.getById(configId, id);
    if (!existing) {
      return Result.fail(
        MenuProductErrors.ProductNotFound,
        `product ${id} not found for configId=${configId}`
      );
    }

    const uploaded = await ProductImages.upload(clientId, id, file);

    let saved: Result<{ row: MenuProduct; previousUrl: string | null }>;
    try {
      saved = await db.transaction(async (tx) => {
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
        return Result.ok({ row: updated, previousUrl: current.image });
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

    const [prices, addons, related] = await Promise.all([
      MenuProductPriceRepository.listByProduct(id),
      MenuProductAddonRepository.listByProduct(id),
      MenuProductRelatedRepository.listByProduct(id),
    ]);

    return Result.ok(
      ProductAssembler.assemble([saved.value.row], prices, addons, related)[0]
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

        if (current.image === null) return Result.ok(null);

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
