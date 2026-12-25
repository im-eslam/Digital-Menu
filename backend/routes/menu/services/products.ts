import { randomUUID } from "node:crypto";
import { Result } from "../../../common/returns.ts";
import { db, type DbExecutor } from "../../../lib/db.ts";
import {
  deleteObject,
  deleteObjects,
  extractKeyFromPublicUrl,
  uploadObject,
} from "../../../lib/r2.ts";
import type { MenuProductAddon } from "../../../models/menu/product-addons.ts";
import type { MenuProductPrice } from "../../../models/menu/product-prices.ts";
import type { MenuProductRelated } from "../../../models/menu/product-related.ts";
import type { MenuProduct } from "../../../models/menu/products.ts";
import { MenuAddonRepository } from "../../../repositories/menu/addons.ts";
import { MenuCategoryRepository } from "../../../repositories/menu/categories.ts";
import { MenuConfigRepository } from "../../../repositories/menu/config.ts";
import {
  MenuProductAddonRepository,
  type InsertMenuProductAddonValues,
  type UpdateMenuProductAddonEntry,
  type UpdateMenuProductAddonPatch,
} from "../../../repositories/menu/product-addons.ts";
import {
  MenuProductPriceRepository,
  type InsertMenuProductPriceValues,
  type UpdateMenuProductPriceEntry,
  type UpdateMenuProductPricePatch,
} from "../../../repositories/menu/product-prices.ts";
import {
  MenuProductRelatedRepository,
  type InsertMenuProductRelatedValues,
  type UpdateMenuProductRelatedEntry,
} from "../../../repositories/menu/product-related.ts";
import {
  MenuProductRepository,
  type InsertMenuProductValues,
  type UpdateMenuProductPatch,
} from "../../../repositories/menu/products.ts";
import type { DeletedCountDto } from "../dtos/read/_helpers.ts";
import {
  toMenuProduct,
  toMenuProductAddon,
  toMenuProductPrice,
  toMenuProductRelated,
  type MenuProductAddonDto,
  type MenuProductDto,
  type MenuProductPriceDto,
  type MenuProductRelatedDto,
} from "../dtos/read/products.ts";
import {
  IMAGE_MIME_EXTENSIONS,
  type DeleteIdsInput,
} from "../dtos/write/_helpers.ts";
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

async function buildProductInsertValues(
  clientId: string,
  items: readonly CreateMenuProductInput[],
  tx: DbExecutor
): Promise<InsertMenuProductValues[]> {
  const nextSortByCategory = new Map<number | null, number>();
  const values: InsertMenuProductValues[] = [];

  for (const item of items) {
    let sortOrder = nextSortByCategory.get(item.categoryId);
    if (sortOrder === undefined) {
      sortOrder = await MenuProductRepository.nextSortOrder(
        clientId,
        item.categoryId,
        tx
      );
    }
    nextSortByCategory.set(item.categoryId, sortOrder + 1);

    values.push({
      configId: clientId,
      categoryId: item.categoryId,
      nameEn: item.nameEn,
      nameAr: item.nameAr,
      descriptionEn: item.descriptionEn,
      descriptionAr: item.descriptionAr,
      image: "",
      isAvailable: item.isAvailable,
      badge: item.badge,
      sortOrder,
    });
  }

  return values;
}

async function insertProductChildren(
  createdProducts: readonly MenuProduct[],
  items: readonly CreateMenuProductInput[],
  tx: DbExecutor
): Promise<{
  prices: MenuProductPrice[];
  addons: MenuProductAddon[];
  related: MenuProductRelated[];
}> {
  const priceValues: InsertMenuProductPriceValues[] = [];
  const addonValues: InsertMenuProductAddonValues[] = [];
  const relatedValues: InsertMenuProductRelatedValues[] = [];

  for (let i = 0; i < createdProducts.length; i++) {
    const productId = createdProducts[i].id;
    const item = items[i];

    item.prices.forEach((p, sortOrder) => {
      priceValues.push({
        productId,
        nameEn: p.nameEn,
        nameAr: p.nameAr,
        price: p.price,
        discount: p.discount,
        sortOrder,
      });
    });

    item.addons.forEach((a, sortOrder) => {
      addonValues.push({
        productId,
        addonId: a.addonId,
        isBaristaWay: a.isBaristaWay,
        sortOrder,
      });
    });

    item.related.forEach((relatedProductId, sortOrder) => {
      relatedValues.push({ productId, relatedProductId, sortOrder });
    });
  }

  const prices = await MenuProductPriceRepository.insertMany(priceValues, tx);
  const addons =
    addonValues.length > 0
      ? await MenuProductAddonRepository.insertMany(addonValues, tx)
      : [];
  const related =
    relatedValues.length > 0
      ? await MenuProductRelatedRepository.insertMany(relatedValues, tx)
      : [];

  return { prices, addons, related };
}

export class MenuProductService {
  static async list(
    clientId: string,
    query: ListMenuProductsQuery
  ): Promise<Result<MenuProductDto[]>> {
    const byConfig = query.categoryId === undefined;
    const categoryId = query.categoryId ?? null;

    const [hasConfig, products, prices, addons, related] = await Promise.all([
      MenuConfigRepository.exists(clientId),
      byConfig
        ? MenuProductRepository.listByConfig(clientId)
        : MenuProductRepository.listByCategory(clientId, categoryId),
      byConfig
        ? MenuProductPriceRepository.listByConfig(clientId)
        : MenuProductPriceRepository.listByCategory(clientId, categoryId),
      byConfig
        ? MenuProductAddonRepository.listByConfig(clientId)
        : MenuProductAddonRepository.listByCategory(clientId, categoryId),
      byConfig
        ? MenuProductRelatedRepository.listByConfig(clientId)
        : MenuProductRelatedRepository.listByCategory(clientId, categoryId),
    ]);

    if (!hasConfig) {
      return Result.fail(
        MenuProductErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    return Result.ok(
      ProductAssembler.assembleFull(products, prices, addons, related)
    );
  }

  static async getById(
    clientId: string,
    id: number
  ): Promise<Result<MenuProductDto>> {
    const row = await MenuProductRepository.getById(clientId, id);
    if (!row) {
      return Result.fail(
        MenuProductErrors.ProductNotFound,
        `product ${id} not found for clientId=${clientId}`
      );
    }

    return Result.ok(await ProductAssembler.loadFullProduct(row));
  }

  static async create(
    clientId: string,
    input: CreateMenuProductInput
  ): Promise<Result<MenuProductDto>> {
    const batch = await MenuProductService.createMany(clientId, {
      items: [input],
    });
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async createMany(
    clientId: string,
    input: CreateManyMenuProductsInput
  ): Promise<Result<MenuProductDto[]>> {
    return db.transaction(async (tx) => {
      const validator = new ProductValidator(clientId, tx);
      const menuCheck = await validator.validateMenuExists();
      if (!menuCheck.isSuccess) return menuCheck;
      const categoryCheck = await validator.validateCategories(
        input.items.map((item) => item.categoryId)
      );
      if (!categoryCheck.isSuccess) return categoryCheck;
      const addonCheck = await validator.validateAddons(
        input.items.flatMap((item) => item.addons.map((addon) => addon.addonId))
      );
      if (!addonCheck.isSuccess) return addonCheck;
      const relatedCheck = await validator.validateRelatedProducts(
        input.items.flatMap((item) => item.related)
      );
      if (!relatedCheck.isSuccess) return relatedCheck;

      const productValues = await buildProductInsertValues(
        clientId,
        input.items,
        tx
      );
      const createdProducts = await MenuProductRepository.insertMany(
        productValues,
        tx
      );
      const children = await insertProductChildren(
        createdProducts,
        input.items,
        tx
      );

      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok(
        ProductAssembler.assembleFull(
          createdProducts,
          children.prices,
          children.addons,
          children.related
        )
      );
    });
  }

  static async update(
    clientId: string,
    id: number,
    input: UpdateMenuProductInput
  ): Promise<Result<MenuProductDto>> {
    const batch = await MenuProductService.applyUpdates(clientId, [
      { id, ...input },
    ]);
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async updateMany(
    clientId: string,
    input: UpdateManyMenuProductsInput
  ): Promise<Result<MenuProductDto[]>> {
    return MenuProductService.applyUpdates(clientId, input.items);
  }

  static async delete(clientId: string, id: number): Promise<Result<void>> {
    const deletedKeys = await db.transaction(
      async (tx): Promise<Result<string[]>> => {
        const current = await MenuProductRepository.getById(clientId, id, tx);
        if (!current) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${id} not found for clientId=${clientId}`
          );
        }

        await MenuProductRepository.delete(clientId, id, tx);
        await MenuConfigRepository.touch(clientId, tx);

        const key = current.image
          ? extractKeyFromPublicUrl(current.image)
          : null;
        return Result.ok(key ? [key] : []);
      }
    );

    if (!deletedKeys.isSuccess) return deletedKeys;

    await deleteObjects(deletedKeys.value).catch(() => {});
    return Result.ok();
  }

  static async deleteMany(
    clientId: string,
    input: DeleteIdsInput
  ): Promise<Result<DeletedCountDto>> {
    const deleted = await db.transaction(
      async (tx): Promise<Result<{ deleted: number; keys: string[] }>> => {
        const validator = new ProductValidator(clientId, tx);
        const menuCheck = await validator.validateMenuExists();
        if (!menuCheck.isSuccess) return menuCheck;

        const existing = await MenuProductRepository.listByConfig(clientId, tx);
        const targetIds = new Set(input.ids);
        const keys = existing
          .filter((row) => targetIds.has(row.id) && row.image !== "")
          .map((row) => extractKeyFromPublicUrl(row.image))
          .filter((key): key is string => key !== null);

        const count = await MenuProductRepository.deleteMany(
          clientId,
          input.ids,
          tx
        );
        if (count > 0) {
          await MenuConfigRepository.touch(clientId, tx);
        }

        return Result.ok({ deleted: count, keys });
      }
    );

    if (!deleted.isSuccess) return deleted;

    await deleteObjects(deleted.value.keys).catch(() => {});
    return Result.ok({ deleted: deleted.value.deleted });
  }

  static async reorder(
    clientId: string,
    input: ReorderMenuProductsInput
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const validator = new ProductValidator(clientId, tx);

      const menuCheck = await validator.validateMenuExists();
      if (!menuCheck.isSuccess) return menuCheck;

      const categoryCheck = await validator.validateCategories([
        input.categoryId,
      ]);
      if (!categoryCheck.isSuccess) return categoryCheck;

      const rows = await MenuProductRepository.listByCategory(
        clientId,
        input.categoryId,
        tx
      );
      const orderCheck = validator.validateOrderPermutation(
        input.categoryId,
        input.ids,
        rows.map((row) => row.id)
      );
      if (!orderCheck.isSuccess) return orderCheck;

      const alreadyOrdered = rows.every(
        (row, index) => row.id === input.ids[index] && row.sortOrder === index
      );
      if (alreadyOrdered) {
        return Result.ok();
      }

      await MenuProductRepository.reorderByCategory(
        clientId,
        input.categoryId,
        input.ids,
        tx
      );
      await MenuConfigRepository.touch(clientId, tx);
      return Result.ok();
    });
  }

  static async uploadImage(
    clientId: string,
    id: number,
    file: File
  ): Promise<Result<MenuProductDto>> {
    const existing = await MenuProductRepository.getById(clientId, id);
    if (!existing) {
      return Result.fail(
        MenuProductErrors.ProductNotFound,
        `product ${id} not found for clientId=${clientId}`
      );
    }

    const mime = file.type.toLowerCase();
    const ext = IMAGE_MIME_EXTENSIONS[mime] ?? "bin";
    const contentType = mime === "image/jpg" ? "image/jpeg" : mime;
    const key = `${clientId}/products/${id}-${randomUUID().slice(0, 8)}.${ext}`;

    const uploaded = await uploadObject({
      key,
      body: Buffer.from(await file.arrayBuffer()),
      contentType,
      cacheControl: "public, max-age=31536000, immutable",
    });

    let txOutcome: Result<{ dto: MenuProductDto; oldKey: string | null }>;
    try {
      txOutcome = await db.transaction(
        async (
          tx
        ): Promise<Result<{ dto: MenuProductDto; oldKey: string | null }>> => {
          const current = await MenuProductRepository.getById(clientId, id, tx);
          if (!current) {
            return Result.fail(
              MenuProductErrors.ProductNotFound,
              `product ${id} vanished before image update for clientId=${clientId}`
            );
          }

          const updated = await MenuProductRepository.update(
            clientId,
            id,
            { image: uploaded.url },
            tx
          );
          if (!updated) {
            return Result.fail(
              MenuProductErrors.ProductNotFound,
              `product ${id} vanished during image update for clientId=${clientId}`
            );
          }

          await MenuConfigRepository.touch(clientId, tx);
          const dto = await ProductAssembler.loadFullProduct(updated, tx);
          const oldKey = current.image
            ? extractKeyFromPublicUrl(current.image)
            : null;
          return Result.ok({ dto, oldKey });
        }
      );
    } catch (error) {
      await deleteObject(uploaded.key).catch(() => {});
      throw error;
    }

    if (!txOutcome.isSuccess) {
      await deleteObject(uploaded.key).catch(() => {});
      return txOutcome;
    }

    const { dto, oldKey } = txOutcome.value;
    if (oldKey && oldKey !== uploaded.key) {
      await deleteObject(oldKey).catch(() => {});
    }

    return Result.ok(dto);
  }

  static async deleteImage(
    clientId: string,
    id: number
  ): Promise<Result<void>> {
    const deletedKey = await db.transaction(
      async (tx): Promise<Result<string | null>> => {
        const current = await MenuProductRepository.getById(clientId, id, tx);
        if (!current) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${id} not found for clientId=${clientId}`
          );
        }

        if (current.image === "") {
          return Result.ok(null);
        }

        await MenuProductRepository.update(clientId, id, { image: "" }, tx);
        await MenuConfigRepository.touch(clientId, tx);
        return Result.ok(extractKeyFromPublicUrl(current.image));
      }
    );

    if (!deletedKey.isSuccess) return deletedKey;

    if (deletedKey.value) {
      await deleteObject(deletedKey.value).catch(() => {});
    }

    return Result.ok();
  }

  private static async applyUpdates(
    clientId: string,
    items: readonly UpdateMenuProductItemInput[]
  ): Promise<Result<MenuProductDto[]>> {
    return db.transaction(async (tx) => {
      const existingById = await MenuProductService.loadTargetProducts(
        clientId,
        items.map((item) => item.id),
        tx
      );
      const validator = new ProductValidator(clientId, tx);

      const existenceCheck = validator.validateProductsExist(
        items.map((item) => item.id),
        existingById
      );
      if (!existenceCheck.isSuccess) return existenceCheck;

      const selfRelationCheck = validator.validateNoSelfRelation(items);
      if (!selfRelationCheck.isSuccess) return selfRelationCheck;

      const categoryCheck = await validator.validateCategories(
        items
          .map((item) => item.categoryId)
          .filter((id): id is number | null => id !== undefined)
      );
      if (!categoryCheck.isSuccess) return categoryCheck;

      const addonCheck = await validator.validateAddons(
        items.flatMap((item) =>
          item.addons ? item.addons.map((addon) => addon.addonId) : []
        )
      );
      if (!addonCheck.isSuccess) return addonCheck;

      const relatedCheck = await validator.validateRelatedProducts(
        items.flatMap((item) => item.related ?? [])
      );
      if (!relatedCheck.isSuccess) return relatedCheck;

      const nextSortByCategory = new Map<number | null, number>();
      const results: MenuProductDto[] = [];
      let anyChanged = false;

      for (const item of items) {
        const updated = await MenuProductService.updateSingleProduct(
          clientId,
          existingById.get(item.id)!,
          item,
          nextSortByCategory,
          validator,
          tx
        );
        if (!updated.isSuccess) return updated;

        if (updated.value.changed) anyChanged = true;
        results.push(updated.value.dto);
      }

      if (anyChanged) {
        await MenuConfigRepository.touch(clientId, tx);
      }

      return Result.ok(results);
    });
  }

  private static async loadTargetProducts(
    clientId: string,
    ids: readonly number[],
    tx: DbExecutor
  ): Promise<Map<number, MenuProduct>> {
    const map = new Map<number, MenuProduct>();
    if (ids.length === 1) {
      const row = await MenuProductRepository.getById(clientId, ids[0], tx);
      if (row) map.set(row.id, row);
      return map;
    }

    const rows = await MenuProductRepository.listByConfig(clientId, tx);
    for (const row of rows) map.set(row.id, row);
    return map;
  }

  private static async buildProductPatch(
    clientId: string,
    current: MenuProduct,
    item: UpdateMenuProductItemInput,
    nextSortByCategory: Map<number | null, number>,
    tx: DbExecutor
  ): Promise<UpdateMenuProductPatch> {
    const patch: UpdateMenuProductPatch = {};

    if (
      item.categoryId !== undefined &&
      item.categoryId !== current.categoryId
    ) {
      let nextSort = nextSortByCategory.get(item.categoryId);
      if (nextSort === undefined) {
        nextSort = await MenuProductRepository.nextSortOrder(
          clientId,
          item.categoryId,
          tx
        );
      }
      nextSortByCategory.set(item.categoryId, nextSort + 1);
      patch.categoryId = item.categoryId;
      patch.sortOrder = nextSort;
    }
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

  private static async updateSingleProduct(
    clientId: string,
    current: MenuProduct,
    item: UpdateMenuProductItemInput,
    nextSortByCategory: Map<number | null, number>,
    validator: ProductValidator,
    tx: DbExecutor
  ): Promise<Result<{ dto: MenuProductDto; changed: boolean }>> {
    const patch = await MenuProductService.buildProductPatch(
      clientId,
      current,
      item,
      nextSortByCategory,
      tx
    );

    let productRow = current;
    let changed = false;

    if (Object.keys(patch).length > 0) {
      const updated = await MenuProductRepository.update(
        clientId,
        item.id,
        patch,
        tx
      );
      if (!updated) {
        return Result.fail(
          MenuProductErrors.ProductNotFound,
          `product ${item.id} vanished before update for clientId=${clientId}`
        );
      }
      productRow = updated;
      changed = true;
    }

    const pricesRes = await MenuProductService.syncPrices(
      item.id,
      item.prices,
      validator,
      tx
    );
    if (!pricesRes.isSuccess) return pricesRes;
    if (pricesRes.value.changed) changed = true;

    const addonsRes = await MenuProductService.syncAddons(
      item.id,
      item.addons,
      tx
    );
    if (addonsRes.changed) changed = true;

    const relatedRes = await MenuProductService.syncRelated(
      item.id,
      item.related,
      tx
    );
    if (relatedRes.changed) changed = true;

    const dto = toMenuProduct(productRow, {
      prices: pricesRes.value.rows.map(toMenuProductPrice),
      addons: addonsRes.rows.map(toMenuProductAddon),
      related: relatedRes.rows.map(toMenuProductRelated),
    });

    return Result.ok({ dto, changed });
  }

  private static async syncPrices(
    productId: number,
    nextPrices: readonly SyncMenuProductPriceInput[] | undefined,
    validator: ProductValidator,
    tx: DbExecutor
  ): Promise<Result<{ rows: MenuProductPrice[]; changed: boolean }>> {
    const current = await MenuProductPriceRepository.listByProduct(
      productId,
      tx
    );
    if (nextPrices === undefined) {
      return Result.ok({ rows: current, changed: false });
    }

    const currentById = new Map(current.map((row) => [row.id, row]));
    const priceIdsCheck = validator.validatePriceIds(
      productId,
      nextPrices,
      currentById
    );
    if (!priceIdsCheck.isSuccess) return priceIdsCheck;

    const keptIds = new Set(
      nextPrices
        .map((item) => item.id)
        .filter((id): id is number => id !== undefined)
    );
    const toDeleteIds = current
      .filter((row) => !keptIds.has(row.id))
      .map((row) => row.id);
    const toUpdate: UpdateMenuProductPriceEntry[] = [];
    const toInsert: InsertMenuProductPriceValues[] = [];

    nextPrices.forEach((item, sortOrder) => {
      if (item.id !== undefined) {
        const prev = currentById.get(item.id)!;
        const patch: UpdateMenuProductPricePatch = {};
        if (item.nameEn !== prev.nameEn) patch.nameEn = item.nameEn;
        if (item.nameAr !== prev.nameAr) patch.nameAr = item.nameAr;
        if (item.price !== prev.price) patch.price = item.price;
        if (item.discount !== prev.discount) patch.discount = item.discount;
        if (sortOrder !== prev.sortOrder) patch.sortOrder = sortOrder;
        if (Object.keys(patch).length > 0) {
          toUpdate.push({ id: item.id, patch });
        }
      } else {
        toInsert.push({
          productId,
          nameEn: item.nameEn,
          nameAr: item.nameAr,
          price: item.price,
          discount: item.discount,
          sortOrder,
        });
      }
    });

    if (
      toDeleteIds.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return Result.ok({ rows: current, changed: false });
    }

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
    return Result.ok({ rows, changed: true });
  }

  private static async syncAddons(
    productId: number,
    nextAddons: readonly MenuProductAddonInput[] | undefined,
    tx: DbExecutor
  ): Promise<{ rows: MenuProductAddon[]; changed: boolean }> {
    const current = await MenuProductAddonRepository.listByProduct(
      productId,
      tx
    );
    if (nextAddons === undefined) {
      return { rows: current, changed: false };
    }

    const currentByAddonId = new Map(current.map((row) => [row.addonId, row]));
    const nextIds = new Set(nextAddons.map((item) => item.addonId));
    const toDeleteIds = current
      .filter((row) => !nextIds.has(row.addonId))
      .map((row) => row.addonId);
    const toUpdate: UpdateMenuProductAddonEntry[] = [];
    const toInsert: InsertMenuProductAddonValues[] = [];

    nextAddons.forEach((item, sortOrder) => {
      const prev = currentByAddonId.get(item.addonId);
      if (prev) {
        const patch: UpdateMenuProductAddonPatch = {};
        if (item.isBaristaWay !== prev.isBaristaWay) {
          patch.isBaristaWay = item.isBaristaWay;
        }
        if (sortOrder !== prev.sortOrder) patch.sortOrder = sortOrder;
        if (Object.keys(patch).length > 0) {
          toUpdate.push({ addonId: item.addonId, patch });
        }
      } else {
        toInsert.push({
          productId,
          addonId: item.addonId,
          isBaristaWay: item.isBaristaWay,
          sortOrder,
        });
      }
    });

    if (
      toDeleteIds.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    if (toDeleteIds.length > 0) {
      await MenuProductAddonRepository.deleteMany(productId, toDeleteIds, tx);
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

  private static async syncRelated(
    productId: number,
    nextRelatedIds: readonly number[] | undefined,
    tx: DbExecutor
  ): Promise<{ rows: MenuProductRelated[]; changed: boolean }> {
    const current = await MenuProductRelatedRepository.listByProduct(
      productId,
      tx
    );
    if (nextRelatedIds === undefined) {
      return { rows: current, changed: false };
    }

    const currentByTargetId = new Map(
      current.map((row) => [row.relatedProductId, row])
    );
    const nextSet = new Set(nextRelatedIds);
    const toDeleteIds = current
      .filter((row) => !nextSet.has(row.relatedProductId))
      .map((row) => row.relatedProductId);
    const toUpdate: UpdateMenuProductRelatedEntry[] = [];
    const toInsert: InsertMenuProductRelatedValues[] = [];

    nextRelatedIds.forEach((relatedProductId, sortOrder) => {
      const prev = currentByTargetId.get(relatedProductId);
      if (prev) {
        if (sortOrder !== prev.sortOrder) {
          toUpdate.push({ relatedProductId, patch: { sortOrder } });
        }
      } else {
        toInsert.push({ productId, relatedProductId, sortOrder });
      }
    });

    if (
      toDeleteIds.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    if (toDeleteIds.length > 0) {
      await MenuProductRelatedRepository.deleteMany(productId, toDeleteIds, tx);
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
}

class ProductAssembler {
  static assembleFull(
    products: readonly MenuProduct[],
    prices: readonly MenuProductPrice[],
    productAddons: readonly MenuProductAddon[],
    productRelated: readonly MenuProductRelated[]
  ): MenuProductDto[] {
    const pricesByProduct = new Map<number, MenuProductPriceDto[]>();
    for (const row of prices) {
      const list = pricesByProduct.get(row.productId) ?? [];
      list.push(toMenuProductPrice(row));
      pricesByProduct.set(row.productId, list);
    }

    const addonsByProduct = new Map<number, MenuProductAddonDto[]>();
    for (const row of productAddons) {
      const list = addonsByProduct.get(row.productId) ?? [];
      list.push(toMenuProductAddon(row));
      addonsByProduct.set(row.productId, list);
    }

    const relatedByProduct = new Map<number, MenuProductRelatedDto[]>();
    for (const row of productRelated) {
      const list = relatedByProduct.get(row.productId) ?? [];
      list.push(toMenuProductRelated(row));
      relatedByProduct.set(row.productId, list);
    }

    return products.map((row) =>
      toMenuProduct(row, {
        prices: pricesByProduct.get(row.id) ?? [],
        addons: addonsByProduct.get(row.id) ?? [],
        related: relatedByProduct.get(row.id) ?? [],
      })
    );
  }

  static async loadFullProduct(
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
}

class ProductValidator {
  private readonly clientId: string;
  private readonly tx: DbExecutor;

  constructor(clientId: string, tx: DbExecutor) {
    this.clientId = clientId;
    this.tx = tx;
  }

  async validateMenuExists(): Promise<Result<void>> {
    const exists = await MenuConfigRepository.exists(this.clientId, this.tx);
    if (!exists) {
      return Result.fail(
        MenuProductErrors.MenuNotFound,
        `menu config not found for clientId=${this.clientId}`
      );
    }
    return Result.ok();
  }

  async validateCategories(
    categoryIds: readonly (number | null)[]
  ): Promise<Result<void>> {
    const uniqueIds = [
      ...new Set(categoryIds.filter((id): id is number => id !== null)),
    ];
    if (uniqueIds.length === 0) return Result.ok();

    if (uniqueIds.length === 1) {
      const row = await MenuCategoryRepository.getById(
        this.clientId,
        uniqueIds[0],
        this.tx
      );
      if (!row) {
        return Result.fail(
          MenuProductErrors.CategoryNotFound,
          `category ${uniqueIds[0]} not found for clientId=${this.clientId}`
        );
      }
      return Result.ok();
    }

    const categories = await MenuCategoryRepository.listByConfig(
      this.clientId,
      this.tx
    );
    const validIds = new Set(categories.map((row) => row.id));
    for (const id of uniqueIds) {
      if (!validIds.has(id)) {
        return Result.fail(
          MenuProductErrors.CategoryNotFound,
          `category ${id} not found for clientId=${this.clientId}`
        );
      }
    }
    return Result.ok();
  }

  async validateAddons(addonIds: readonly number[]): Promise<Result<void>> {
    const uniqueIds = [...new Set(addonIds)];
    if (uniqueIds.length === 0) return Result.ok();

    const addons = await MenuAddonRepository.listByConfig(
      this.clientId,
      this.tx
    );
    const validIds = new Set(addons.map((row) => row.id));
    for (const id of uniqueIds) {
      if (!validIds.has(id)) {
        return Result.fail(
          MenuProductErrors.AddonNotFound,
          `addon ${id} not found for clientId=${this.clientId}`
        );
      }
    }
    return Result.ok();
  }

  async validateRelatedProducts(
    relatedIds: readonly number[]
  ): Promise<Result<void>> {
    const uniqueIds = [...new Set(relatedIds)];
    if (uniqueIds.length === 0) return Result.ok();

    const allExist = await MenuProductRepository.existByIds(
      this.clientId,
      uniqueIds,
      this.tx
    );
    if (!allExist) {
      return Result.fail(
        MenuProductErrors.RelatedProductNotFound,
        `one or more related products not found for clientId=${this.clientId}`
      );
    }
    return Result.ok();
  }

  validateProductsExist(
    ids: readonly number[],
    existingById: ReadonlyMap<number, MenuProduct>
  ): Result<void> {
    for (const id of ids) {
      if (!existingById.has(id)) {
        return Result.fail(
          MenuProductErrors.ProductNotFound,
          `product ${id} not found for clientId=${this.clientId}`
        );
      }
    }
    return Result.ok();
  }

  validateNoSelfRelation(
    items: readonly UpdateMenuProductItemInput[]
  ): Result<void> {
    for (const item of items) {
      if (item.related !== undefined && item.related.includes(item.id)) {
        return Result.fail(
          MenuProductErrors.CannotRelateSelf,
          `product ${item.id} cannot relate to itself`
        );
      }
    }
    return Result.ok();
  }

  validatePriceIds(
    productId: number,
    prices: readonly SyncMenuProductPriceInput[],
    existingById: ReadonlyMap<number, MenuProductPrice>
  ): Result<void> {
    for (const item of prices) {
      if (item.id !== undefined && !existingById.has(item.id)) {
        return Result.fail(
          MenuProductErrors.PriceNotFound,
          `price ${item.id} not found for productId=${productId}`
        );
      }
    }
    return Result.ok();
  }

  validateOrderPermutation(
    categoryId: number | null,
    submittedIds: readonly number[],
    existingIds: readonly number[]
  ): Result<void> {
    const existing = new Set(existingIds);
    const seen = new Set<number>();
    const valid =
      submittedIds.length === existingIds.length &&
      existing.size === existingIds.length &&
      submittedIds.every((id) => {
        if (!existing.has(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      });

    if (!valid) {
      return Result.fail(
        MenuProductErrors.InvalidIds,
        `invalid product reorder ids for categoryId=${String(categoryId)} clientId=${this.clientId}`
      );
    }
    return Result.ok();
  }
}
