import { randomUUID } from "node:crypto";
import { Result } from "../../../common/returns.ts";
import { db, type DbExecutor } from "../../../lib/db.ts";
import {
  deleteObject,
  deleteObjects,
  extractKeyFromPublicUrl,
  uploadObject,
  type UploadedObject,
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

      const addonCheck = await ProductAddons.validateOwnership(
        clientId,
        input.items.flatMap((item) =>
          item.addons.map((addon) => addon.addonId)
        ),
        tx
      );
      if (!addonCheck.isSuccess) return addonCheck;

      const relatedCheck = await ProductRelated.validateTargetsExist(
        clientId,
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
            clientId,
            item.categoryId,
            tx
          );
        }
        nextSortByCategory.set(item.categoryId, sortOrder + 1);

        productValues.push({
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

      const createdProducts = await MenuProductRepository.insertMany(
        productValues,
        tx
      );

      const prices = await ProductPrices.insertForProducts(
        createdProducts,
        input.items,
        tx
      );
      const addons = await ProductAddons.insertForProducts(
        createdProducts,
        input.items,
        tx
      );
      const related = await ProductRelated.insertForProducts(
        createdProducts,
        input.items,
        tx
      );

      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok(
        ProductAssembler.assembleFull(createdProducts, prices, addons, related)
      );
    });
  }

  static async update(
    clientId: string,
    id: number,
    input: UpdateMenuProductInput
  ): Promise<Result<MenuProductDto>> {
    const batch = await MenuProductService.updateMany(clientId, {
      items: [{ id, ...input }],
    });
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async updateMany(
    clientId: string,
    input: UpdateManyMenuProductsInput
  ): Promise<Result<MenuProductDto[]>> {
    return db.transaction(async (tx) => {
      const existingById = new Map<number, MenuProduct>();
      if (input.items.length === 1) {
        const row = await MenuProductRepository.getById(
          clientId,
          input.items[0].id,
          tx
        );
        if (row) existingById.set(row.id, row);
      } else {
        const rows = await MenuProductRepository.listByConfig(clientId, tx);
        for (const row of rows) existingById.set(row.id, row);
      }

      const validator = new ProductValidator(clientId, tx);

      const existenceCheck = validator.validateProductsExist(
        input.items.map((item) => item.id),
        existingById
      );
      if (!existenceCheck.isSuccess) return existenceCheck;

      const selfRelationCheck = ProductRelated.validateNoSelfRelation(
        input.items
      );
      if (!selfRelationCheck.isSuccess) return selfRelationCheck;

      const categoryCheck = await validator.validateCategories(
        input.items
          .map((item) => item.categoryId)
          .filter((id): id is number | null => id !== undefined)
      );
      if (!categoryCheck.isSuccess) return categoryCheck;

      const addonCheck = await ProductAddons.validateOwnership(
        clientId,
        input.items.flatMap((item) =>
          item.addons ? item.addons.map((addon) => addon.addonId) : []
        ),
        tx
      );
      if (!addonCheck.isSuccess) return addonCheck;

      const relatedCheck = await ProductRelated.validateTargetsExist(
        clientId,
        input.items.flatMap((item) => item.related ?? []),
        tx
      );
      if (!relatedCheck.isSuccess) return relatedCheck;

      const priceIdsCheck = await ProductPrices.validateIdsExist(
        clientId,
        input.items,
        tx
      );
      if (!priceIdsCheck.isSuccess) return priceIdsCheck;

      const nextSortByCategory = new Map<number | null, number>();
      const results: MenuProductDto[] = [];
      let anyChanged = false;

      for (const item of input.items) {
        const current = existingById.get(item.id)!;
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

        let productRow = current;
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
          anyChanged = true;
        }

        const pricesRes = await ProductPrices.sync(item.id, item.prices, tx);
        if (pricesRes.changed) anyChanged = true;

        const addonsRes = await ProductAddons.sync(item.id, item.addons, tx);
        if (addonsRes.changed) anyChanged = true;

        const relatedRes = await ProductRelated.sync(item.id, item.related, tx);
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
        await MenuConfigRepository.touch(clientId, tx);
      }

      return Result.ok(results);
    });
  }

  static async delete(clientId: string, id: number): Promise<Result<void>> {
    const deletedImage = await db.transaction(
      async (tx): Promise<Result<string>> => {
        const current = await MenuProductRepository.getById(clientId, id, tx);
        if (!current) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${id} not found for clientId=${clientId}`
          );
        }

        await MenuProductRepository.delete(clientId, id, tx);
        await MenuConfigRepository.touch(clientId, tx);
        return Result.ok(current.image);
      }
    );

    if (!deletedImage.isSuccess) return deletedImage;

    await ProductImages.delete(deletedImage.value);
    return Result.ok();
  }

  static async deleteMany(
    clientId: string,
    input: DeleteIdsInput
  ): Promise<Result<DeletedCountDto>> {
    const deleted = await db.transaction(
      async (tx): Promise<Result<{ deleted: number; images: string[] }>> => {
        const validator = new ProductValidator(clientId, tx);
        const menuCheck = await validator.validateMenuExists();
        if (!menuCheck.isSuccess) return menuCheck;

        const existing = await MenuProductRepository.listByConfig(clientId, tx);
        const targetIds = new Set(input.ids);
        const images = existing
          .filter((row) => targetIds.has(row.id) && row.image !== "")
          .map((row) => row.image);

        const count = await MenuProductRepository.deleteMany(
          clientId,
          input.ids,
          tx
        );
        if (count > 0) {
          await MenuConfigRepository.touch(clientId, tx);
        }

        return Result.ok({ deleted: count, images });
      }
    );

    if (!deleted.isSuccess) return deleted;

    await ProductImages.deleteMany(deleted.value.images);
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

    return ProductImages.replace(clientId, id, file, (imageUrl) =>
      db.transaction(async (tx) => {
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
          { image: imageUrl },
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
        return Result.ok({ value: dto, previousUrl: current.image });
      })
    );
  }

  static async deleteImage(
    clientId: string,
    id: number
  ): Promise<Result<void>> {
    const deletedImage = await db.transaction(
      async (tx): Promise<Result<string>> => {
        const current = await MenuProductRepository.getById(clientId, id, tx);
        if (!current) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${id} not found for clientId=${clientId}`
          );
        }

        if (current.image === "") {
          return Result.ok("");
        }

        await MenuProductRepository.update(clientId, id, { image: "" }, tx);
        await MenuConfigRepository.touch(clientId, tx);
        return Result.ok(current.image);
      }
    );

    if (!deletedImage.isSuccess) return deletedImage;

    await ProductImages.delete(deletedImage.value);
    return Result.ok();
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

  static async replace<T>(
    clientId: string,
    productId: number,
    file: File,
    persistUrl: (
      url: string
    ) => Promise<Result<{ value: T; previousUrl: string }>>
  ): Promise<Result<T>> {
    const uploaded = await ProductImages.upload(clientId, productId, file);

    let persisted: Result<{ value: T; previousUrl: string }>;
    try {
      persisted = await persistUrl(uploaded.url);
    } catch (error) {
      await deleteObject(uploaded.key).catch(() => {});
      throw error;
    }

    if (!persisted.isSuccess) {
      await deleteObject(uploaded.key).catch(() => {});
      return persisted;
    }

    if (
      persisted.value.previousUrl &&
      persisted.value.previousUrl !== uploaded.url
    ) {
      await ProductImages.delete(persisted.value.previousUrl);
    }

    return Result.ok(persisted.value.value);
  }

  static async delete(imageUrl: string): Promise<void> {
    if (!imageUrl) return;
    const key = extractKeyFromPublicUrl(imageUrl);
    if (!key) return;
    await deleteObject(key).catch(() => {});
  }

  static async deleteMany(imageUrls: readonly string[]): Promise<void> {
    const keys = imageUrls
      .filter((url) => url !== "")
      .map((url) => extractKeyFromPublicUrl(url))
      .filter((key): key is string => key !== null);

    if (keys.length === 0) return;
    await deleteObjects(keys).catch(() => {});
  }
}

class ProductPrices {
  static async validateIdsExist(
    clientId: string,
    items: readonly UpdateMenuProductItemInput[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const itemsWithPriceIds = items.filter((item) =>
      item.prices?.some((price) => price.id !== undefined)
    );
    if (itemsWithPriceIds.length === 0) return Result.ok();

    const rows =
      itemsWithPriceIds.length === 1
        ? await MenuProductPriceRepository.listByProduct(
            itemsWithPriceIds[0].id,
            tx
          )
        : await MenuProductPriceRepository.listByConfig(clientId, tx);

    const ownerByPriceId = new Map(rows.map((row) => [row.id, row.productId]));

    for (const item of itemsWithPriceIds) {
      for (const price of item.prices ?? []) {
        if (
          price.id !== undefined &&
          ownerByPriceId.get(price.id) !== item.id
        ) {
          return Result.fail(
            MenuProductErrors.PriceNotFound,
            `price ${price.id} not found for productId=${item.id}`
          );
        }
      }
    }

    return Result.ok();
  }

  static async insertForProducts(
    createdProducts: readonly MenuProduct[],
    items: readonly CreateMenuProductInput[],
    tx: DbExecutor
  ): Promise<MenuProductPrice[]> {
    const values: InsertMenuProductPriceValues[] = [];
    for (let i = 0; i < createdProducts.length; i++) {
      const productId = createdProducts[i].id;
      items[i].prices.forEach((p, sortOrder) => {
        values.push({
          productId,
          nameEn: p.nameEn,
          nameAr: p.nameAr,
          price: p.price,
          discount: p.discount,
          sortOrder,
        });
      });
    }

    return MenuProductPriceRepository.insertMany(values, tx);
  }

  static async sync(
    productId: number,
    nextPrices: readonly SyncMenuProductPriceInput[] | undefined,
    tx: DbExecutor
  ): Promise<{ rows: MenuProductPrice[]; changed: boolean }> {
    const current = await MenuProductPriceRepository.listByProduct(
      productId,
      tx
    );
    if (nextPrices === undefined) {
      return { rows: current, changed: false };
    }

    const currentById = new Map(current.map((row) => [row.id, row]));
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
      return { rows: current, changed: false };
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
    return { rows, changed: true };
  }

  static groupByProduct(
    rows: readonly MenuProductPrice[]
  ): Map<number, MenuProductPriceDto[]> {
    const map = new Map<number, MenuProductPriceDto[]>();
    for (const row of rows) {
      const list = map.get(row.productId) ?? [];
      list.push(toMenuProductPrice(row));
      map.set(row.productId, list);
    }
    return map;
  }
}

class ProductAddons {
  static async validateOwnership(
    clientId: string,
    addonIds: readonly number[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const uniqueIds = [...new Set(addonIds)];
    if (uniqueIds.length === 0) return Result.ok();

    const addons = await MenuAddonRepository.listByConfig(clientId, tx);
    const validIds = new Set(addons.map((row) => row.id));
    for (const id of uniqueIds) {
      if (!validIds.has(id)) {
        return Result.fail(
          MenuProductErrors.AddonNotFound,
          `addon ${id} not found for clientId=${clientId}`
        );
      }
    }
    return Result.ok();
  }

  static async insertForProducts(
    createdProducts: readonly MenuProduct[],
    items: readonly CreateMenuProductInput[],
    tx: DbExecutor
  ): Promise<MenuProductAddon[]> {
    const values: InsertMenuProductAddonValues[] = [];
    for (let i = 0; i < createdProducts.length; i++) {
      const productId = createdProducts[i].id;
      items[i].addons.forEach((a, sortOrder) => {
        values.push({
          productId,
          addonId: a.addonId,
          isBaristaWay: a.isBaristaWay,
          sortOrder,
        });
      });
    }

    return values.length > 0
      ? MenuProductAddonRepository.insertMany(values, tx)
      : [];
  }

  static async sync(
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

  static groupByProduct(
    rows: readonly MenuProductAddon[]
  ): Map<number, MenuProductAddonDto[]> {
    const map = new Map<number, MenuProductAddonDto[]>();
    for (const row of rows) {
      const list = map.get(row.productId) ?? [];
      list.push(toMenuProductAddon(row));
      map.set(row.productId, list);
    }
    return map;
  }
}

class ProductRelated {
  static validateNoSelfRelation(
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

  static async validateTargetsExist(
    clientId: string,
    relatedIds: readonly number[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const uniqueIds = [...new Set(relatedIds)];
    if (uniqueIds.length === 0) return Result.ok();

    const allExist = await MenuProductRepository.existByIds(
      clientId,
      uniqueIds,
      tx
    );
    if (!allExist) {
      return Result.fail(
        MenuProductErrors.RelatedProductNotFound,
        `one or more related products not found for clientId=${clientId}`
      );
    }
    return Result.ok();
  }

  static async insertForProducts(
    createdProducts: readonly MenuProduct[],
    items: readonly CreateMenuProductInput[],
    tx: DbExecutor
  ): Promise<MenuProductRelated[]> {
    const values: InsertMenuProductRelatedValues[] = [];
    for (let i = 0; i < createdProducts.length; i++) {
      const productId = createdProducts[i].id;
      items[i].related.forEach((relatedProductId, sortOrder) => {
        values.push({ productId, relatedProductId, sortOrder });
      });
    }

    return values.length > 0
      ? MenuProductRelatedRepository.insertMany(values, tx)
      : [];
  }

  static async sync(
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

  static groupByProduct(
    rows: readonly MenuProductRelated[]
  ): Map<number, MenuProductRelatedDto[]> {
    const map = new Map<number, MenuProductRelatedDto[]>();
    for (const row of rows) {
      const list = map.get(row.productId) ?? [];
      list.push(toMenuProductRelated(row));
      map.set(row.productId, list);
    }
    return map;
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

class ProductAssembler {
  static assembleFull(
    products: readonly MenuProduct[],
    prices: readonly MenuProductPrice[],
    productAddons: readonly MenuProductAddon[],
    productRelated: readonly MenuProductRelated[]
  ): MenuProductDto[] {
    const pricesByProduct = ProductPrices.groupByProduct(prices);
    const addonsByProduct = ProductAddons.groupByProduct(productAddons);
    const relatedByProduct = ProductRelated.groupByProduct(productRelated);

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
