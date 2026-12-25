import { randomUUID } from "node:crypto";
import { Result } from "../../../common/returns.ts";
import { db, type DbExecutor } from "../../../lib/db.ts";
import { logger } from "../../../lib/logger.ts";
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

interface VerifiedImageFormat {
  readonly ext: string;
  readonly contentType: string;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GIF87A_MAGIC = Buffer.from("GIF87a");
const GIF89A_MAGIC = Buffer.from("GIF89a");
const RIFF_MAGIC = Buffer.from("RIFF");
const WEBP_MAGIC = Buffer.from("WEBP");
const FTYP_MAGIC = Buffer.from("ftyp");

function detectImageFormat(buf: Buffer): VerifiedImageFormat | null {
  if (
    buf.length >= 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  ) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }

  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_MAGIC)) {
    return { ext: "png", contentType: "image/png" };
  }

  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).equals(GIF87A_MAGIC) ||
      buf.subarray(0, 6).equals(GIF89A_MAGIC))
  ) {
    return { ext: "gif", contentType: "image/gif" };
  }

  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).equals(RIFF_MAGIC) &&
    buf.subarray(8, 12).equals(WEBP_MAGIC)
  ) {
    return { ext: "webp", contentType: "image/webp" };
  }

  if (buf.length >= 12 && buf.subarray(4, 8).equals(FTYP_MAGIC)) {
    const rawSize = buf.readUInt32BE(0);
    const boxEnd = Math.min(buf.length, rawSize >= 12 ? rawSize : buf.length);
    const majorBrand = buf.subarray(8, 12).toString("ascii");
    if (majorBrand === "avif" || majorBrand === "avis") {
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

function normalizeDeclaredMime(mime: string): string {
  const lower = mime.toLowerCase();
  return lower === "image/jpg" ? "image/jpeg" : lower;
}

function isExactIdPermutation(
  submittedIds: readonly number[],
  existingIds: readonly number[]
): boolean {
  if (submittedIds.length !== existingIds.length) {
    return false;
  }

  const existing = new Set(existingIds);
  if (existing.size !== existingIds.length) {
    return false;
  }

  const seen = new Set<number>();
  for (const id of submittedIds) {
    if (!existing.has(id) || seen.has(id)) {
      return false;
    }
    seen.add(id);
  }

  return true;
}

function assembleProductDtos(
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

async function loadProductDto(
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

async function syncProductPrices(
  productId: number,
  nextPrices: readonly SyncMenuProductPriceInput[],
  tx: DbExecutor
): Promise<Result<{ rows: MenuProductPrice[]; changed: boolean }>> {
  const currentPrices = await MenuProductPriceRepository.listByProduct(
    productId,
    tx
  );
  const currentById = new Map(currentPrices.map((row) => [row.id, row]));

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
  const toDeleteIds = currentPrices
    .filter((row) => !keptIds.has(row.id))
    .map((row) => row.id);

  const toUpdateEntries: UpdateMenuProductPriceEntry[] = [];
  const toInsertValues: InsertMenuProductPriceValues[] = [];

  for (let index = 0; index < nextPrices.length; index++) {
    const item = nextPrices[index];
    if (item.id !== undefined) {
      const current = currentById.get(item.id)!;
      const patch: UpdateMenuProductPricePatch = {};
      if (item.nameEn !== current.nameEn) patch.nameEn = item.nameEn;
      if (item.nameAr !== current.nameAr) patch.nameAr = item.nameAr;
      if (item.price !== current.price) patch.price = item.price;
      if (item.discount !== current.discount) patch.discount = item.discount;
      if (index !== current.sortOrder) patch.sortOrder = index;
      if (Object.keys(patch).length > 0) {
        toUpdateEntries.push({ id: item.id, patch });
      }
    } else {
      toInsertValues.push({
        productId,
        nameEn: item.nameEn,
        nameAr: item.nameAr,
        price: item.price,
        discount: item.discount,
        sortOrder: index,
      });
    }
  }

  const changed =
    toDeleteIds.length > 0 ||
    toUpdateEntries.length > 0 ||
    toInsertValues.length > 0;
  if (!changed) {
    return Result.ok({ rows: currentPrices, changed: false });
  }

  if (toDeleteIds.length > 0) {
    await MenuProductPriceRepository.deleteMany(productId, toDeleteIds, tx);
  }
  if (toUpdateEntries.length > 0) {
    await MenuProductPriceRepository.updateMany(productId, toUpdateEntries, tx);
  }
  if (toInsertValues.length > 0) {
    await MenuProductPriceRepository.insertMany(toInsertValues, tx);
  }

  const rows = await MenuProductPriceRepository.listByProduct(productId, tx);
  return Result.ok({ rows, changed: true });
}

async function syncProductAddons(
  productId: number,
  nextAddons: readonly MenuProductAddonInput[],
  tx: DbExecutor
): Promise<{ rows: MenuProductAddon[]; changed: boolean }> {
  const currentAddons = await MenuProductAddonRepository.listByProduct(
    productId,
    tx
  );
  const currentByAddonId = new Map(
    currentAddons.map((row) => [row.addonId, row])
  );
  const nextAddonIds = new Set(nextAddons.map((item) => item.addonId));

  const toDeleteAddonIds = currentAddons
    .filter((row) => !nextAddonIds.has(row.addonId))
    .map((row) => row.addonId);

  const toUpdateEntries: UpdateMenuProductAddonEntry[] = [];
  const toInsertValues: InsertMenuProductAddonValues[] = [];

  for (let index = 0; index < nextAddons.length; index++) {
    const item = nextAddons[index];
    const current = currentByAddonId.get(item.addonId);
    if (current) {
      const patch: UpdateMenuProductAddonPatch = {};
      if (item.isBaristaWay !== current.isBaristaWay) {
        patch.isBaristaWay = item.isBaristaWay;
      }
      if (index !== current.sortOrder) {
        patch.sortOrder = index;
      }
      if (Object.keys(patch).length > 0) {
        toUpdateEntries.push({ addonId: item.addonId, patch });
      }
    } else {
      toInsertValues.push({
        productId,
        addonId: item.addonId,
        isBaristaWay: item.isBaristaWay,
        sortOrder: index,
      });
    }
  }

  const changed =
    toDeleteAddonIds.length > 0 ||
    toUpdateEntries.length > 0 ||
    toInsertValues.length > 0;
  if (!changed) {
    return { rows: currentAddons, changed: false };
  }

  if (toDeleteAddonIds.length > 0) {
    await MenuProductAddonRepository.deleteMany(
      productId,
      toDeleteAddonIds,
      tx
    );
  }
  if (toUpdateEntries.length > 0) {
    await MenuProductAddonRepository.updateMany(productId, toUpdateEntries, tx);
  }
  if (toInsertValues.length > 0) {
    await MenuProductAddonRepository.insertMany(toInsertValues, tx);
  }

  const rows = await MenuProductAddonRepository.listByProduct(productId, tx);
  return { rows, changed: true };
}

async function syncProductRelated(
  productId: number,
  nextRelatedIds: readonly number[],
  tx: DbExecutor
): Promise<{ rows: MenuProductRelated[]; changed: boolean }> {
  const currentRelated = await MenuProductRelatedRepository.listByProduct(
    productId,
    tx
  );
  const currentByTargetId = new Map(
    currentRelated.map((row) => [row.relatedProductId, row])
  );
  const nextSet = new Set(nextRelatedIds);

  const toDeleteTargetIds = currentRelated
    .filter((row) => !nextSet.has(row.relatedProductId))
    .map((row) => row.relatedProductId);

  const toUpdateEntries: UpdateMenuProductRelatedEntry[] = [];
  const toInsertValues: InsertMenuProductRelatedValues[] = [];

  for (let index = 0; index < nextRelatedIds.length; index++) {
    const relatedProductId = nextRelatedIds[index];
    const current = currentByTargetId.get(relatedProductId);
    if (current) {
      if (index !== current.sortOrder) {
        toUpdateEntries.push({
          relatedProductId,
          patch: { sortOrder: index },
        });
      }
    } else {
      toInsertValues.push({
        productId,
        relatedProductId,
        sortOrder: index,
      });
    }
  }

  const changed =
    toDeleteTargetIds.length > 0 ||
    toUpdateEntries.length > 0 ||
    toInsertValues.length > 0;
  if (!changed) {
    return { rows: currentRelated, changed: false };
  }

  if (toDeleteTargetIds.length > 0) {
    await MenuProductRelatedRepository.deleteMany(
      productId,
      toDeleteTargetIds,
      tx
    );
  }
  if (toUpdateEntries.length > 0) {
    await MenuProductRelatedRepository.updateMany(
      productId,
      toUpdateEntries,
      tx
    );
  }
  if (toInsertValues.length > 0) {
    await MenuProductRelatedRepository.insertMany(toInsertValues, tx);
  }

  const rows = await MenuProductRelatedRepository.listByProduct(productId, tx);
  return { rows, changed: true };
}

async function runProductUpdates(
  clientId: string,
  items: readonly UpdateMenuProductItemInput[]
): Promise<Result<MenuProductDto[]>> {
  return db.transaction(async (tx) => {
    const existingById = new Map<number, MenuProduct>();
    if (items.length === 1) {
      const single = await MenuProductRepository.getById(
        clientId,
        items[0].id,
        tx
      );
      if (single) {
        existingById.set(single.id, single);
      }
    } else {
      const all = await MenuProductRepository.listByConfig(clientId, tx);
      for (const row of all) {
        existingById.set(row.id, row);
      }
    }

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

    const categoryIdsToCheck = [
      ...new Set(
        items
          .map((item) => item.categoryId)
          .filter((id): id is number => id !== undefined && id !== null)
      ),
    ];
    if (categoryIdsToCheck.length === 1) {
      const cat = await MenuCategoryRepository.getById(
        clientId,
        categoryIdsToCheck[0],
        tx
      );
      if (!cat) {
        return Result.fail(
          MenuProductErrors.CategoryNotFound,
          `category ${categoryIdsToCheck[0]} not found for clientId=${clientId}`
        );
      }
    } else if (categoryIdsToCheck.length > 1) {
      const categories = await MenuCategoryRepository.listByConfig(
        clientId,
        tx
      );
      const validCategories = new Set(categories.map((row) => row.id));
      for (const catId of categoryIdsToCheck) {
        if (!validCategories.has(catId)) {
          return Result.fail(
            MenuProductErrors.CategoryNotFound,
            `category ${catId} not found for clientId=${clientId}`
          );
        }
      }
    }

    const addonIdsToCheck = [
      ...new Set(
        items.flatMap((item) =>
          item.addons ? item.addons.map((addon) => addon.addonId) : []
        )
      ),
    ];
    if (addonIdsToCheck.length > 0) {
      const addons = await MenuAddonRepository.listByConfig(clientId, tx);
      const validAddons = new Set(addons.map((row) => row.id));
      for (const addonId of addonIdsToCheck) {
        if (!validAddons.has(addonId)) {
          return Result.fail(
            MenuProductErrors.AddonNotFound,
            `addon ${addonId} not found for clientId=${clientId}`
          );
        }
      }
    }

    const relatedIdsToCheck = [
      ...new Set(items.flatMap((item) => item.related ?? [])),
    ];
    if (relatedIdsToCheck.length > 0) {
      const allExist = await MenuProductRepository.existByIds(
        clientId,
        relatedIdsToCheck,
        tx
      );
      if (!allExist) {
        return Result.fail(
          MenuProductErrors.RelatedProductNotFound,
          `one or more related products not found for clientId=${clientId}`
        );
      }
    }

    const nextSortByCategory = new Map<number | null, number>();
    const allocateSortOrder = async (
      categoryId: number | null
    ): Promise<number> => {
      let next = nextSortByCategory.get(categoryId);
      if (next === undefined) {
        next = await MenuProductRepository.nextSortOrder(
          clientId,
          categoryId,
          tx
        );
      }
      nextSortByCategory.set(categoryId, next + 1);
      return next;
    };

    const results: MenuProductDto[] = [];
    let anyChanged = false;

    for (const item of items) {
      const current = existingById.get(item.id)!;
      const patch: UpdateMenuProductPatch = {};

      if (
        item.categoryId !== undefined &&
        item.categoryId !== current.categoryId
      ) {
        patch.categoryId = item.categoryId;
        patch.sortOrder = await allocateSortOrder(item.categoryId);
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

      let priceRows: MenuProductPrice[];
      if (item.prices !== undefined) {
        const syncedPrices = await syncProductPrices(item.id, item.prices, tx);
        if (!syncedPrices.isSuccess) {
          return syncedPrices;
        }
        priceRows = syncedPrices.value.rows;
        if (syncedPrices.value.changed) anyChanged = true;
      } else {
        priceRows = await MenuProductPriceRepository.listByProduct(item.id, tx);
      }

      let addonRows: MenuProductAddon[];
      if (item.addons !== undefined) {
        const syncedAddons = await syncProductAddons(item.id, item.addons, tx);
        addonRows = syncedAddons.rows;
        if (syncedAddons.changed) anyChanged = true;
      } else {
        addonRows = await MenuProductAddonRepository.listByProduct(item.id, tx);
      }

      let relatedRows: MenuProductRelated[];
      if (item.related !== undefined) {
        const syncedRelated = await syncProductRelated(
          item.id,
          item.related,
          tx
        );
        relatedRows = syncedRelated.rows;
        if (syncedRelated.changed) anyChanged = true;
      } else {
        relatedRows = await MenuProductRelatedRepository.listByProduct(
          item.id,
          tx
        );
      }

      results.push(
        toMenuProduct(productRow, {
          prices: priceRows.map(toMenuProductPrice),
          addons: addonRows.map(toMenuProductAddon),
          related: relatedRows.map(toMenuProductRelated),
        })
      );
    }

    if (anyChanged) {
      await MenuConfigRepository.touch(clientId, tx);
    }

    return Result.ok(results);
  });
}

export class MenuProductService {
  static async list(
    clientId: string,
    query: ListMenuProductsQuery
  ): Promise<Result<MenuProductDto[]>> {
    if (query.categoryId === undefined) {
      const [hasConfig, products, prices, productAddons, productRelated] =
        await Promise.all([
          MenuConfigRepository.exists(clientId),
          MenuProductRepository.listByConfig(clientId),
          MenuProductPriceRepository.listByConfig(clientId),
          MenuProductAddonRepository.listByConfig(clientId),
          MenuProductRelatedRepository.listByConfig(clientId),
        ]);
      if (!hasConfig) {
        return Result.fail(
          MenuProductErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      return Result.ok(
        assembleProductDtos(products, prices, productAddons, productRelated)
      );
    }

    const [hasConfig, products, prices, productAddons, productRelated] =
      await Promise.all([
        MenuConfigRepository.exists(clientId),
        MenuProductRepository.listByCategory(clientId, query.categoryId),
        MenuProductPriceRepository.listByCategory(clientId, query.categoryId),
        MenuProductAddonRepository.listByCategory(clientId, query.categoryId),
        MenuProductRelatedRepository.listByCategory(clientId, query.categoryId),
      ]);
    if (!hasConfig) {
      return Result.fail(
        MenuProductErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    return Result.ok(
      assembleProductDtos(products, prices, productAddons, productRelated)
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

    return Result.ok(await loadProductDto(row));
  }

  static async create(
    clientId: string,
    input: CreateMenuProductInput
  ): Promise<Result<MenuProductDto>> {
    const batchResult = await MenuProductService.createMany(clientId, {
      items: [input],
    });
    if (!batchResult.isSuccess) {
      return batchResult;
    }

    return Result.ok(batchResult.value[0]);
  }

  static async createMany(
    clientId: string,
    input: CreateManyMenuProductsInput
  ): Promise<Result<MenuProductDto[]>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuProductErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const categoryIds = [
        ...new Set(
          input.items
            .map((item) => item.categoryId)
            .filter((id): id is number => id !== null)
        ),
      ];
      if (categoryIds.length === 1) {
        const category = await MenuCategoryRepository.getById(
          clientId,
          categoryIds[0],
          tx
        );
        if (!category) {
          return Result.fail(
            MenuProductErrors.CategoryNotFound,
            `category ${categoryIds[0]} not found for clientId=${clientId}`
          );
        }
      } else if (categoryIds.length > 1) {
        const categories = await MenuCategoryRepository.listByConfig(
          clientId,
          tx
        );
        const validCategories = new Set(categories.map((row) => row.id));
        for (const catId of categoryIds) {
          if (!validCategories.has(catId)) {
            return Result.fail(
              MenuProductErrors.CategoryNotFound,
              `category ${catId} not found for clientId=${clientId}`
            );
          }
        }
      }

      const addonIds = [
        ...new Set(
          input.items.flatMap((item) =>
            item.addons.map((addon) => addon.addonId)
          )
        ),
      ];
      if (addonIds.length > 0) {
        const addons = await MenuAddonRepository.listByConfig(clientId, tx);
        const validAddons = new Set(addons.map((row) => row.id));
        for (const addonId of addonIds) {
          if (!validAddons.has(addonId)) {
            return Result.fail(
              MenuProductErrors.AddonNotFound,
              `addon ${addonId} not found for clientId=${clientId}`
            );
          }
        }
      }

      const relatedIds = [
        ...new Set(input.items.flatMap((item) => item.related)),
      ];
      if (relatedIds.length > 0) {
        const allExist = await MenuProductRepository.existByIds(
          clientId,
          relatedIds,
          tx
        );
        if (!allExist) {
          return Result.fail(
            MenuProductErrors.RelatedProductNotFound,
            `one or more related products not found for clientId=${clientId}`
          );
        }
      }

      const nextSortByCategory = new Map<number | null, number>();
      const distinctBuckets = [
        ...new Set(input.items.map((item) => item.categoryId)),
      ];
      for (const bucket of distinctBuckets) {
        const base = await MenuProductRepository.nextSortOrder(
          clientId,
          bucket,
          tx
        );
        nextSortByCategory.set(bucket, base);
      }

      const productValues = input.items.map((item) => {
        const sortOrder = nextSortByCategory.get(item.categoryId)!;
        nextSortByCategory.set(item.categoryId, sortOrder + 1);
        return {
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
        };
      });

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

        for (let pIdx = 0; pIdx < item.prices.length; pIdx++) {
          const p = item.prices[pIdx];
          priceValues.push({
            productId,
            nameEn: p.nameEn,
            nameAr: p.nameAr,
            price: p.price,
            discount: p.discount,
            sortOrder: pIdx,
          });
        }

        for (let aIdx = 0; aIdx < item.addons.length; aIdx++) {
          const a = item.addons[aIdx];
          addonValues.push({
            productId,
            addonId: a.addonId,
            isBaristaWay: a.isBaristaWay,
            sortOrder: aIdx,
          });
        }

        for (let rIdx = 0; rIdx < item.related.length; rIdx++) {
          relatedValues.push({
            productId,
            relatedProductId: item.related[rIdx],
            sortOrder: rIdx,
          });
        }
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
        assembleProductDtos(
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
    const result = await runProductUpdates(clientId, [{ id, ...input }]);
    if (!result.isSuccess) {
      return result;
    }

    return Result.ok(result.value[0]);
  }

  static async updateMany(
    clientId: string,
    input: UpdateManyMenuProductsInput
  ): Promise<Result<MenuProductDto[]>> {
    return runProductUpdates(clientId, input.items);
  }

  static async delete(clientId: string, id: number): Promise<Result<void>> {
    const txOutcome = await db.transaction(
      async (tx): Promise<Result<string | null>> => {
        const current = await MenuProductRepository.getById(clientId, id, tx);
        if (!current) {
          return Result.fail(
            MenuProductErrors.ProductNotFound,
            `product ${id} not found for clientId=${clientId}`
          );
        }

        await MenuProductRepository.delete(clientId, id, tx);
        await MenuConfigRepository.touch(clientId, tx);

        const oldKey = current.image
          ? extractKeyFromPublicUrl(current.image)
          : null;
        return Result.ok(oldKey);
      }
    );

    if (!txOutcome.isSuccess) {
      return txOutcome;
    }

    if (txOutcome.value !== null) {
      await deleteObject(txOutcome.value).catch((err) =>
        logger.warn(
          { err, key: txOutcome.value },
          "Failed to delete product image from R2"
        )
      );
    }

    return Result.ok();
  }

  static async deleteMany(
    clientId: string,
    input: DeleteIdsInput
  ): Promise<Result<DeletedCountDto>> {
    const txOutcome = await db.transaction(
      async (
        tx
      ): Promise<Result<{ deleted: number; oldKeys: readonly string[] }>> => {
        const hasConfig = await MenuConfigRepository.exists(clientId, tx);
        if (!hasConfig) {
          return Result.fail(
            MenuProductErrors.MenuNotFound,
            `menu config not found for clientId=${clientId}`
          );
        }

        const existing = await MenuProductRepository.listByConfig(clientId, tx);
        const targetIds = new Set(input.ids);
        const oldKeys = existing
          .filter((row) => targetIds.has(row.id) && row.image !== "")
          .map((row) => extractKeyFromPublicUrl(row.image))
          .filter((key): key is string => key !== null);

        const deleted = await MenuProductRepository.deleteMany(
          clientId,
          input.ids,
          tx
        );
        if (deleted > 0) {
          await MenuConfigRepository.touch(clientId, tx);
        }

        return Result.ok({ deleted, oldKeys });
      }
    );

    if (!txOutcome.isSuccess) {
      return txOutcome;
    }

    if (txOutcome.value.oldKeys.length > 0) {
      await deleteObjects(txOutcome.value.oldKeys).catch((err) =>
        logger.warn(
          { err, keys: txOutcome.value.oldKeys },
          "Failed to bulk-delete product images from R2"
        )
      );
    }

    return Result.ok({ deleted: txOutcome.value.deleted });
  }

  static async reorder(
    clientId: string,
    input: ReorderMenuProductsInput
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuProductErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      if (input.categoryId !== null) {
        const category = await MenuCategoryRepository.getById(
          clientId,
          input.categoryId,
          tx
        );
        if (!category) {
          return Result.fail(
            MenuProductErrors.CategoryNotFound,
            `category ${input.categoryId} not found for clientId=${clientId}`
          );
        }
      }

      const rows = await MenuProductRepository.listByCategory(
        clientId,
        input.categoryId,
        tx
      );
      const existingIds = rows.map((row) => row.id);
      if (!isExactIdPermutation(input.ids, existingIds)) {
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

    const buffer = Buffer.from(await file.arrayBuffer());
    const detected = detectImageFormat(buffer);
    if (
      !detected ||
      detected.contentType !== normalizeDeclaredMime(file.type)
    ) {
      return Result.fail(
        MenuProductFieldErrors.ImageInvalidType,
        `invalid image content or MIME mismatch for product ${id}`
      );
    }

    const shortId = randomUUID().slice(0, 8);
    const key = `${clientId}/products/${id}-${shortId}.${detected.ext}`;
    const uploaded = await uploadObject({
      key,
      body: buffer,
      contentType: detected.contentType,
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
          const dto = await loadProductDto(updated, tx);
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
    if (oldKey !== null && oldKey !== uploaded.key) {
      await deleteObject(oldKey).catch((err) =>
        logger.warn(
          { err, key: oldKey },
          "Failed to delete replaced product image from R2"
        )
      );
    }

    return Result.ok(dto);
  }

  static async deleteImage(
    clientId: string,
    id: number
  ): Promise<Result<void>> {
    const txOutcome = await db.transaction(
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

    if (!txOutcome.isSuccess) {
      return txOutcome;
    }

    if (txOutcome.value !== null) {
      await deleteObject(txOutcome.value).catch((err) =>
        logger.warn(
          { err, key: txOutcome.value },
          "Failed to delete cleared product image from R2"
        )
      );
    }

    return Result.ok();
  }
}
