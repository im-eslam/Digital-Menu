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
import type { DeleteIdsInput } from "../dtos/write/_helpers.ts";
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
import {
  MenuProductErrors,
  MenuProductFieldErrors,
} from "../errors/products.ts";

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
      ProductAssembler.assembleMany(products, prices, addons, related)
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

    return Result.ok(await ProductAssembler.loadOne(row));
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
      const menuCheck = await validator.ensureMenuExists();
      if (!menuCheck.isSuccess) return menuCheck;

      const refCheck = await validator.verifyReferences({
        categoryIds: input.items.map((item) => item.categoryId),
        addonIds: input.items.flatMap((item) =>
          item.addons.map((addon) => addon.addonId)
        ),
        relatedIds: input.items.flatMap((item) => item.related),
      });
      if (!refCheck.isSuccess) return refCheck;

      const session = new ProductWriteSession(clientId, tx);
      const productValues = [];
      for (const item of input.items) {
        const sortOrder = await session.allocateSortOrder(item.categoryId);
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

      const priceValues: InsertMenuProductPriceValues[] = [];
      const addonValues: InsertMenuProductAddonValues[] = [];
      const relatedValues: InsertMenuProductRelatedValues[] = [];

      for (let i = 0; i < createdProducts.length; i++) {
        const productId = createdProducts[i].id;
        const item = input.items[i];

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

      const createdPrices = await MenuProductPriceRepository.insertMany(
        priceValues,
        tx
      );
      const createdAddons =
        addonValues.length > 0
          ? await MenuProductAddonRepository.insertMany(addonValues, tx)
          : [];
      const createdRelated =
        relatedValues.length > 0
          ? await MenuProductRelatedRepository.insertMany(relatedValues, tx)
          : [];

      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok(
        ProductAssembler.assembleMany(
          createdProducts,
          createdPrices,
          createdAddons,
          createdRelated
        )
      );
    });
  }

  static async update(
    clientId: string,
    id: number,
    input: UpdateMenuProductInput
  ): Promise<Result<MenuProductDto>> {
    const batch = await MenuProductService.runUpdates(clientId, [
      { id, ...input },
    ]);
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async updateMany(
    clientId: string,
    input: UpdateManyMenuProductsInput
  ): Promise<Result<MenuProductDto[]>> {
    return MenuProductService.runUpdates(clientId, input.items);
  }

  private static async runUpdates(
    clientId: string,
    items: readonly UpdateMenuProductItemInput[]
  ): Promise<Result<MenuProductDto[]>> {
    return db.transaction(async (tx) => {
      const existingById = await ProductAssembler.loadExistingMap(
        clientId,
        items.map((item) => item.id),
        tx
      );

      const targetCheck = ProductValidator.verifyUpdateTargets(
        clientId,
        items,
        existingById
      );
      if (!targetCheck.isSuccess) return targetCheck;

      const validator = new ProductValidator(clientId, tx);
      const refCheck = await validator.verifyReferences({
        categoryIds: items
          .map((item) => item.categoryId)
          .filter((id): id is number | null => id !== undefined),
        addonIds: items.flatMap((item) =>
          item.addons ? item.addons.map((addon) => addon.addonId) : []
        ),
        relatedIds: items.flatMap((item) => item.related ?? []),
      });
      if (!refCheck.isSuccess) return refCheck;

      const session = new ProductWriteSession(clientId, tx);
      const results: MenuProductDto[] = [];

      for (const item of items) {
        const current = existingById.get(item.id)!;
        const productResult = await session.updateProductRow(current, item);
        if (!productResult.isSuccess) return productResult;

        const pricesResult = await session.syncPrices(item.id, item.prices);
        if (!pricesResult.isSuccess) return pricesResult;

        const addonRows = await session.syncAddons(item.id, item.addons);
        const relatedRows = await session.syncRelated(item.id, item.related);

        results.push(
          toMenuProduct(productResult.value, {
            prices: pricesResult.value.map(toMenuProductPrice),
            addons: addonRows.map(toMenuProductAddon),
            related: relatedRows.map(toMenuProductRelated),
          })
        );
      }

      await session.touchIfDirty();
      return Result.ok(results);
    });
  }

  static async delete(clientId: string, id: number): Promise<Result<void>> {
    const txOutcome = await db.transaction(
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

    if (!txOutcome.isSuccess) return txOutcome;

    await ProductImageStorage.deleteAfterCommit([txOutcome.value]);
    return Result.ok();
  }

  static async deleteMany(
    clientId: string,
    input: DeleteIdsInput
  ): Promise<Result<DeletedCountDto>> {
    const txOutcome = await db.transaction(
      async (
        tx
      ): Promise<Result<{ deleted: number; images: readonly string[] }>> => {
        const validator = new ProductValidator(clientId, tx);
        const menuCheck = await validator.ensureMenuExists();
        if (!menuCheck.isSuccess) return menuCheck;

        const existing = await MenuProductRepository.listByConfig(clientId, tx);
        const targetIds = new Set(input.ids);
        const images = existing
          .filter((row) => targetIds.has(row.id) && row.image !== "")
          .map((row) => row.image);

        const deleted = await MenuProductRepository.deleteMany(
          clientId,
          input.ids,
          tx
        );
        if (deleted > 0) {
          await MenuConfigRepository.touch(clientId, tx);
        }

        return Result.ok({ deleted, images });
      }
    );

    if (!txOutcome.isSuccess) return txOutcome;

    await ProductImageStorage.deleteAfterCommit(txOutcome.value.images);
    return Result.ok({ deleted: txOutcome.value.deleted });
  }

  static async reorder(
    clientId: string,
    input: ReorderMenuProductsInput
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const validator = new ProductValidator(clientId, tx);
      const menuCheck = await validator.ensureMenuExists();
      if (!menuCheck.isSuccess) return menuCheck;

      const catCheck = await validator.ensureCategoryExists(input.categoryId);
      if (!catCheck.isSuccess) return catCheck;

      const rows = await MenuProductRepository.listByCategory(
        clientId,
        input.categoryId,
        tx
      );
      const existingIds = rows.map((row) => row.id);
      if (!ProductValidator.isExactPermutation(input.ids, existingIds)) {
        return Result.fail(
          MenuProductErrors.InvalidIds,
          `invalid product reorder ids for categoryId=${String(input.categoryId)} clientId=${clientId}`
        );
      }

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

    const verified = await ProductImageStorage.verifyFile(file);
    if (!verified.isSuccess) return verified;

    const uploaded = await ProductImageStorage.upload(
      clientId,
      id,
      verified.value
    );

    let txOutcome: Result<{ dto: MenuProductDto; oldImage: string }>;
    try {
      txOutcome = await db.transaction(
        async (
          tx
        ): Promise<Result<{ dto: MenuProductDto; oldImage: string }>> => {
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
          const dto = await ProductAssembler.loadOne(updated, tx);
          return Result.ok({ dto, oldImage: current.image });
        }
      );
    } catch (error) {
      await ProductImageStorage.rollbackObject(uploaded.key);
      throw error;
    }

    if (!txOutcome.isSuccess) {
      await ProductImageStorage.rollbackObject(uploaded.key);
      return txOutcome;
    }

    if (txOutcome.value.oldImage !== uploaded.url) {
      await ProductImageStorage.deleteAfterCommit([txOutcome.value.oldImage]);
    }
    return Result.ok(txOutcome.value.dto);
  }

  static async deleteImage(
    clientId: string,
    id: number
  ): Promise<Result<void>> {
    const txOutcome = await db.transaction(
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

    if (!txOutcome.isSuccess) return txOutcome;

    await ProductImageStorage.deleteAfterCommit([txOutcome.value]);
    return Result.ok();
  }
}

class ProductAssembler {
  static assembleMany(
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

  static async loadOne(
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

  static async loadExistingMap(
    clientId: string,
    targetIds: readonly number[],
    tx: DbExecutor
  ): Promise<Map<number, MenuProduct>> {
    const map = new Map<number, MenuProduct>();
    if (targetIds.length === 1) {
      const row = await MenuProductRepository.getById(
        clientId,
        targetIds[0],
        tx
      );
      if (row) map.set(row.id, row);
      return map;
    }

    const rows = await MenuProductRepository.listByConfig(clientId, tx);
    for (const row of rows) {
      map.set(row.id, row);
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

  async ensureMenuExists(): Promise<Result<void>> {
    const exists = await MenuConfigRepository.exists(this.clientId, this.tx);
    if (!exists) {
      return Result.fail(
        MenuProductErrors.MenuNotFound,
        `menu config not found for clientId=${this.clientId}`
      );
    }
    return Result.ok();
  }

  async ensureCategoryExists(categoryId: number | null): Promise<Result<void>> {
    if (categoryId === null) return Result.ok();

    const category = await MenuCategoryRepository.getById(
      this.clientId,
      categoryId,
      this.tx
    );
    if (!category) {
      return Result.fail(
        MenuProductErrors.CategoryNotFound,
        `category ${categoryId} not found for clientId=${this.clientId}`
      );
    }
    return Result.ok();
  }

  async verifyReferences(refs: {
    readonly categoryIds: readonly (number | null)[];
    readonly addonIds: readonly number[];
    readonly relatedIds: readonly number[];
  }): Promise<Result<void>> {
    const uniqueCategoryIds = [
      ...new Set(refs.categoryIds.filter((id): id is number => id !== null)),
    ];
    if (uniqueCategoryIds.length === 1) {
      const check = await this.ensureCategoryExists(uniqueCategoryIds[0]);
      if (!check.isSuccess) return check;
    } else if (uniqueCategoryIds.length > 1) {
      const categories = await MenuCategoryRepository.listByConfig(
        this.clientId,
        this.tx
      );
      const validIds = new Set(categories.map((row) => row.id));
      for (const catId of uniqueCategoryIds) {
        if (!validIds.has(catId)) {
          return Result.fail(
            MenuProductErrors.CategoryNotFound,
            `category ${catId} not found for clientId=${this.clientId}`
          );
        }
      }
    }

    const uniqueAddonIds = [...new Set(refs.addonIds)];
    if (uniqueAddonIds.length > 0) {
      const addons = await MenuAddonRepository.listByConfig(
        this.clientId,
        this.tx
      );
      const validIds = new Set(addons.map((row) => row.id));
      for (const addonId of uniqueAddonIds) {
        if (!validIds.has(addonId)) {
          return Result.fail(
            MenuProductErrors.AddonNotFound,
            `addon ${addonId} not found for clientId=${this.clientId}`
          );
        }
      }
    }

    const uniqueRelatedIds = [...new Set(refs.relatedIds)];
    if (uniqueRelatedIds.length > 0) {
      const allExist = await MenuProductRepository.existByIds(
        this.clientId,
        uniqueRelatedIds,
        this.tx
      );
      if (!allExist) {
        return Result.fail(
          MenuProductErrors.RelatedProductNotFound,
          `one or more related products not found for clientId=${this.clientId}`
        );
      }
    }

    return Result.ok();
  }

  static verifyUpdateTargets(
    clientId: string,
    items: readonly UpdateMenuProductItemInput[],
    existingById: ReadonlyMap<number, MenuProduct>
  ): Result<void> {
    for (const item of items) {
      if (!existingById.has(item.id)) {
        return Result.fail(
          MenuProductErrors.ProductNotFound,
          `product ${item.id} not found for clientId=${clientId}`
        );
      }
      if (item.related !== undefined && item.related.includes(item.id)) {
        return Result.fail(
          MenuProductErrors.CannotRelateSelf,
          `product ${item.id} cannot relate to itself`
        );
      }
    }
    return Result.ok();
  }

  static isExactPermutation(
    submittedIds: readonly number[],
    existingIds: readonly number[]
  ): boolean {
    if (submittedIds.length !== existingIds.length) return false;

    const existing = new Set(existingIds);
    if (existing.size !== existingIds.length) return false;

    const seen = new Set<number>();
    for (const id of submittedIds) {
      if (!existing.has(id) || seen.has(id)) return false;
      seen.add(id);
    }
    return true;
  }
}

class ProductWriteSession {
  private readonly clientId: string;
  private readonly tx: DbExecutor;
  private readonly nextSortByCategory = new Map<number | null, number>();
  private dirty = false;

  constructor(clientId: string, tx: DbExecutor) {
    this.clientId = clientId;
    this.tx = tx;
  }

  async allocateSortOrder(categoryId: number | null): Promise<number> {
    let next = this.nextSortByCategory.get(categoryId);
    if (next === undefined) {
      next = await MenuProductRepository.nextSortOrder(
        this.clientId,
        categoryId,
        this.tx
      );
    }
    this.nextSortByCategory.set(categoryId, next + 1);
    return next;
  }

  async updateProductRow(
    current: MenuProduct,
    item: UpdateMenuProductItemInput
  ): Promise<Result<MenuProduct>> {
    const patch: UpdateMenuProductPatch = {};

    if (
      item.categoryId !== undefined &&
      item.categoryId !== current.categoryId
    ) {
      patch.categoryId = item.categoryId;
      patch.sortOrder = await this.allocateSortOrder(item.categoryId);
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

    if (Object.keys(patch).length === 0) {
      return Result.ok(current);
    }

    const updated = await MenuProductRepository.update(
      this.clientId,
      current.id,
      patch,
      this.tx
    );
    if (!updated) {
      return Result.fail(
        MenuProductErrors.ProductNotFound,
        `product ${current.id} vanished before update for clientId=${this.clientId}`
      );
    }

    this.dirty = true;
    return Result.ok(updated);
  }

  async syncPrices(
    productId: number,
    nextPrices?: readonly SyncMenuProductPriceInput[]
  ): Promise<Result<MenuProductPrice[]>> {
    const current = await MenuProductPriceRepository.listByProduct(
      productId,
      this.tx
    );
    if (nextPrices === undefined) {
      return Result.ok(current);
    }

    const currentById = new Map(current.map((row) => [row.id, row]));
    for (const item of nextPrices) {
      if (item.id !== undefined && !currentById.has(item.id)) {
        return Result.fail(
          MenuProductErrors.PriceNotFound,
          `price ${item.id} not found for productId=${productId}`
        );
      }
    }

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
      return Result.ok(current);
    }

    if (toDeleteIds.length > 0) {
      await MenuProductPriceRepository.deleteMany(
        productId,
        toDeleteIds,
        this.tx
      );
    }
    if (toUpdate.length > 0) {
      await MenuProductPriceRepository.updateMany(productId, toUpdate, this.tx);
    }
    if (toInsert.length > 0) {
      await MenuProductPriceRepository.insertMany(toInsert, this.tx);
    }

    this.dirty = true;
    return Result.ok(
      await MenuProductPriceRepository.listByProduct(productId, this.tx)
    );
  }

  async syncAddons(
    productId: number,
    nextAddons?: readonly MenuProductAddonInput[]
  ): Promise<MenuProductAddon[]> {
    const current = await MenuProductAddonRepository.listByProduct(
      productId,
      this.tx
    );
    if (nextAddons === undefined) {
      return current;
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
      return current;
    }

    if (toDeleteIds.length > 0) {
      await MenuProductAddonRepository.deleteMany(
        productId,
        toDeleteIds,
        this.tx
      );
    }
    if (toUpdate.length > 0) {
      await MenuProductAddonRepository.updateMany(productId, toUpdate, this.tx);
    }
    if (toInsert.length > 0) {
      await MenuProductAddonRepository.insertMany(toInsert, this.tx);
    }

    this.dirty = true;
    return MenuProductAddonRepository.listByProduct(productId, this.tx);
  }

  async syncRelated(
    productId: number,
    nextRelatedIds?: readonly number[]
  ): Promise<MenuProductRelated[]> {
    const current = await MenuProductRelatedRepository.listByProduct(
      productId,
      this.tx
    );
    if (nextRelatedIds === undefined) {
      return current;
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
      return current;
    }

    if (toDeleteIds.length > 0) {
      await MenuProductRelatedRepository.deleteMany(
        productId,
        toDeleteIds,
        this.tx
      );
    }
    if (toUpdate.length > 0) {
      await MenuProductRelatedRepository.updateMany(
        productId,
        toUpdate,
        this.tx
      );
    }
    if (toInsert.length > 0) {
      await MenuProductRelatedRepository.insertMany(toInsert, this.tx);
    }

    this.dirty = true;
    return MenuProductRelatedRepository.listByProduct(productId, this.tx);
  }

  async touchIfDirty(): Promise<void> {
    if (this.dirty) {
      await MenuConfigRepository.touch(this.clientId, this.tx);
    }
  }
}

class ProductImageStorage {
  private static readonly PNG_MAGIC = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  private static readonly GIF87A_MAGIC = Buffer.from("GIF87a");
  private static readonly GIF89A_MAGIC = Buffer.from("GIF89a");
  private static readonly RIFF_MAGIC = Buffer.from("RIFF");
  private static readonly WEBP_MAGIC = Buffer.from("WEBP");
  private static readonly FTYP_MAGIC = Buffer.from("ftyp");

  static async verifyFile(
    file: File
  ): Promise<Result<{ buffer: Buffer; ext: string; contentType: string }>> {
    const buffer = Buffer.from(await file.arrayBuffer());
    const detected = ProductImageStorage.detectFormat(buffer);
    const declaredMime =
      file.type.toLowerCase() === "image/jpg"
        ? "image/jpeg"
        : file.type.toLowerCase();

    if (!detected || detected.contentType !== declaredMime) {
      return Result.fail(
        MenuProductFieldErrors.ImageInvalidType,
        "invalid image content or MIME mismatch"
      );
    }

    return Result.ok({ buffer, ...detected });
  }

  static async upload(
    clientId: string,
    productId: number,
    verified: { buffer: Buffer; ext: string; contentType: string }
  ): Promise<UploadedObject> {
    const shortId = randomUUID().slice(0, 8);
    const key = `${clientId}/products/${productId}-${shortId}.${verified.ext}`;
    return uploadObject({
      key,
      body: verified.buffer,
      contentType: verified.contentType,
      cacheControl: "public, max-age=31536000, immutable",
    });
  }

  static async rollbackObject(key: string): Promise<void> {
    await deleteObject(key).catch(() => {});
  }

  static async deleteAfterCommit(images: readonly string[]): Promise<void> {
    const keys = images
      .filter((img) => img !== "")
      .map((img) => extractKeyFromPublicUrl(img))
      .filter((key): key is string => key !== null);

    if (keys.length === 0) return;

    if (keys.length === 1) {
      await deleteObject(keys[0]).catch((err) =>
        logger.warn({ err, key: keys[0] }, "Failed to delete product R2 image")
      );
      return;
    }

    await deleteObjects(keys).catch((err) =>
      logger.warn({ err, keys }, "Failed to bulk-delete product R2 images")
    );
  }

  private static detectFormat(
    buf: Buffer
  ): { ext: string; contentType: string } | null {
    if (
      buf.length >= 3 &&
      buf[0] === 0xff &&
      buf[1] === 0xd8 &&
      buf[2] === 0xff
    ) {
      return { ext: "jpg", contentType: "image/jpeg" };
    }

    if (
      buf.length >= 8 &&
      buf.subarray(0, 8).equals(ProductImageStorage.PNG_MAGIC)
    ) {
      return { ext: "png", contentType: "image/png" };
    }

    if (
      buf.length >= 6 &&
      (buf.subarray(0, 6).equals(ProductImageStorage.GIF87A_MAGIC) ||
        buf.subarray(0, 6).equals(ProductImageStorage.GIF89A_MAGIC))
    ) {
      return { ext: "gif", contentType: "image/gif" };
    }

    if (
      buf.length >= 12 &&
      buf.subarray(0, 4).equals(ProductImageStorage.RIFF_MAGIC) &&
      buf.subarray(8, 12).equals(ProductImageStorage.WEBP_MAGIC)
    ) {
      return { ext: "webp", contentType: "image/webp" };
    }

    if (
      buf.length >= 12 &&
      buf.subarray(4, 8).equals(ProductImageStorage.FTYP_MAGIC)
    ) {
      const rawSize = buf.readUInt32BE(0);
      const boxEnd = Math.min(buf.length, rawSize >= 12 ? rawSize : buf.length);
      const major = buf.subarray(8, 12).toString("ascii");
      if (major === "avif" || major === "avis") {
        return { ext: "avif", contentType: "image/avif" };
      }
      for (let offset = 16; offset + 4 <= boxEnd; offset += 4) {
        const brand = buf.subarray(offset, offset + 4).toString("ascii");
        if (brand === "avif" || brand === "avis") {
          return { ext: "avif", contentType: "image/avif" };
        }
      }
    }

    return null;
  }
}
