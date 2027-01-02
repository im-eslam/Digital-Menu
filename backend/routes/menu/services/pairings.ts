import { Result } from "../../../common/returns.ts";
import { db, type DbExecutor } from "../../../lib/db.ts";
import type { MenuPairingItem } from "../../../models/menu-pairing-items.ts";
import type { MenuPairing } from "../../../models/menu-pairings.ts";
import { MenuConfigRepository } from "../../../repositories/menu-config.ts";
import {
  MenuPairingItemRepository,
  type InsertMenuPairingItemValues,
  type UpdateMenuPairingItemEntry,
  type UpdateMenuPairingItemPatch,
} from "../../../repositories/menu-pairing-items.ts";
import {
  MenuPairingRepository,
  type InsertMenuPairingValues,
  type UpdateMenuPairingEntry,
  type UpdateMenuPairingPatch,
} from "../../../repositories/menu-pairings.ts";
import { MenuProductRepository } from "../../../repositories/menu-products.ts";
import {
  toMenuPairing,
  toMenuPairingItem,
  type MenuPairingDto,
} from "../dtos/read/pairings.ts";
import type {
  CreateManyMenuPairingsInput,
  CreateMenuPairingInput,
  MenuPairingItemInput,
  ReorderMenuPairingsInput,
  UpdateManyMenuPairingsInput,
  UpdateMenuPairingInput,
  UpdateMenuPairingItemInput,
} from "../dtos/write/pairings.ts";
import { MenuPairingErrors } from "../errors/pairings.ts";

class PairingAssembler {
  static groupByPairing(
    rows: readonly MenuPairingItem[]
  ): Map<number, MenuPairingItem[]>;
  static groupByPairing<TDto>(
    rows: readonly MenuPairingItem[],
    mapRow: (row: MenuPairingItem) => TDto
  ): Map<number, TDto[]>;
  static groupByPairing<TDto = MenuPairingItem>(
    rows: readonly MenuPairingItem[],
    mapRow?: (row: MenuPairingItem) => TDto
  ): Map<number, (MenuPairingItem | TDto)[]> {
    const grouped = new Map<number, (MenuPairingItem | TDto)[]>();
    for (const row of rows) {
      const item = mapRow ? mapRow(row) : row;
      const list = grouped.get(row.pairingId);
      if (list) list.push(item);
      else grouped.set(row.pairingId, [item]);
    }
    return grouped;
  }

  static assemble(
    pairings: readonly MenuPairing[],
    items: readonly MenuPairingItem[]
  ): MenuPairingDto[] {
    const itemsByPairing = PairingAssembler.groupByPairing(
      items,
      toMenuPairingItem
    );
    return pairings.map((pairing) =>
      toMenuPairing(pairing, itemsByPairing.get(pairing.id) ?? [])
    );
  }
}

class PairingItems {
  static async validateProducts(
    configId: number,
    productIds: readonly number[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const uniqueIds = [...new Set(productIds)];
    if (uniqueIds.length === 0) return Result.ok();

    const allExist = await MenuProductRepository.exists(
      configId,
      uniqueIds,
      tx
    );
    if (!allExist) {
      return Result.fail(
        MenuPairingErrors.ProductNotFound,
        `one or more pairing products not found for configId=${configId}`
      );
    }
    return Result.ok();
  }

  static async sync(
    configId: number,
    entries: readonly {
      pairingId: number;
      items: readonly MenuPairingItemInput[] | undefined;
    }[],
    options: { isNew: boolean },
    tx: DbExecutor
  ): Promise<{ rows: MenuPairingItem[]; changed: boolean }> {
    const current = options.isNew
      ? []
      : await PairingItems.loadCurrent(configId, entries, tx);
    const byPairing = PairingAssembler.groupByPairing(current);

    const toDelete = PairingItems.collectDeletes(entries, byPairing);
    const toUpdate = PairingItems.collectUpdates(entries, byPairing);
    const toInsert = PairingItems.collectInserts(configId, entries, byPairing);

    if (
      toDelete.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    await PairingItems.applyDeletes(toDelete, tx);
    await PairingItems.applyUpdates(toUpdate, tx);
    const inserted = await MenuPairingItemRepository.insertMany(toInsert, tx);

    if (options.isNew) {
      return { rows: inserted, changed: inserted.length > 0 };
    }

    const rows = await PairingItems.loadCurrent(configId, entries, tx);
    return { rows, changed: true };
  }

  private static loadCurrent(
    configId: number,
    entries: readonly { pairingId: number }[],
    tx: DbExecutor
  ): Promise<MenuPairingItem[]> {
    if (entries.length === 0) return Promise.resolve([]);
    return entries.length === 1
      ? MenuPairingItemRepository.listByPairing(entries[0].pairingId, tx)
      : MenuPairingItemRepository.list(configId, tx);
  }

  private static collectDeletes(
    entries: readonly {
      pairingId: number;
      items: readonly MenuPairingItemInput[] | undefined;
    }[],
    byPairing: Map<number, MenuPairingItem[]>
  ): { pairingId: number; productIds: number[] }[] {
    const toDelete: { pairingId: number; productIds: number[] }[] = [];
    for (const { pairingId, items } of entries) {
      if (items === undefined) continue;
      const existing = byPairing.get(pairingId) ?? [];
      const nextIds = new Set(items.map((item) => item.productId));
      const productIds = existing
        .filter((row) => !nextIds.has(row.productId))
        .map((row) => row.productId);
      if (productIds.length > 0) toDelete.push({ pairingId, productIds });
    }
    return toDelete;
  }

  private static collectUpdates(
    entries: readonly {
      pairingId: number;
      items: readonly MenuPairingItemInput[] | undefined;
    }[],
    byPairing: Map<number, MenuPairingItem[]>
  ): { pairingId: number; patches: UpdateMenuPairingItemEntry[] }[] {
    const toUpdate: {
      pairingId: number;
      patches: UpdateMenuPairingItemEntry[];
    }[] = [];
    for (const { pairingId, items } of entries) {
      if (items === undefined) continue;
      const existingByProduct = new Map(
        (byPairing.get(pairingId) ?? []).map((row) => [row.productId, row])
      );
      const patches: UpdateMenuPairingItemEntry[] = [];
      items.forEach((item, sortOrder) => {
        const prev = existingByProduct.get(item.productId);
        if (!prev) return;
        const patch = PairingItems.buildPatch(prev, item, sortOrder);
        if (Object.keys(patch).length > 0) {
          patches.push({ productId: item.productId, patch });
        }
      });
      if (patches.length > 0) toUpdate.push({ pairingId, patches });
    }
    return toUpdate;
  }

  private static collectInserts(
    configId: number,
    entries: readonly {
      pairingId: number;
      items: readonly MenuPairingItemInput[] | undefined;
    }[],
    byPairing: Map<number, MenuPairingItem[]>
  ): InsertMenuPairingItemValues[] {
    const toInsert: InsertMenuPairingItemValues[] = [];
    for (const { pairingId, items } of entries) {
      if (items === undefined) continue;
      const existingIds = new Set(
        (byPairing.get(pairingId) ?? []).map((row) => row.productId)
      );
      items.forEach((item, sortOrder) => {
        if (existingIds.has(item.productId)) return;
        toInsert.push({
          configId,
          pairingId,
          productId: item.productId,
          quantity: item.quantity,
          sortOrder,
        });
      });
    }
    return toInsert;
  }

  private static buildPatch(
    prev: MenuPairingItem,
    next: MenuPairingItemInput,
    sortOrder: number
  ): UpdateMenuPairingItemPatch {
    const patch: UpdateMenuPairingItemPatch = {};
    if (next.quantity !== prev.quantity) patch.quantity = next.quantity;
    if (sortOrder !== prev.sortOrder) patch.sortOrder = sortOrder;
    return patch;
  }

  private static async applyDeletes(
    items: readonly { pairingId: number; productIds: readonly number[] }[],
    tx: DbExecutor
  ): Promise<void> {
    for (const { pairingId, productIds } of items) {
      await MenuPairingItemRepository.deleteMany(pairingId, productIds, tx);
    }
  }

  private static async applyUpdates(
    items: readonly {
      pairingId: number;
      patches: readonly UpdateMenuPairingItemEntry[];
    }[],
    tx: DbExecutor
  ): Promise<void> {
    for (const { pairingId, patches } of items) {
      await MenuPairingItemRepository.updateMany(pairingId, patches, tx);
    }
  }
}

export class MenuPairingService {
  static async list(configId: number): Promise<Result<MenuPairingDto[]>> {
    const [pairings, items] = await Promise.all([
      MenuPairingRepository.list(configId),
      MenuPairingItemRepository.list(configId),
    ]);

    return Result.ok(PairingAssembler.assemble(pairings, items));
  }

  static async getById(
    configId: number,
    id: number
  ): Promise<Result<MenuPairingDto>> {
    const row = await MenuPairingRepository.getById(configId, id);
    if (!row) {
      return Result.fail(
        MenuPairingErrors.PairingNotFound,
        `pairing ${id} not found for configId=${configId}`
      );
    }

    const items = await MenuPairingItemRepository.listByPairing(row.id);
    return Result.ok(toMenuPairing(row, items.map(toMenuPairingItem)));
  }

  static async create(
    configId: number,
    input: CreateMenuPairingInput
  ): Promise<Result<MenuPairingDto>> {
    const batch = await MenuPairingService.createMany(configId, {
      items: [input],
    });
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async createMany(
    configId: number,
    input: CreateManyMenuPairingsInput
  ): Promise<Result<MenuPairingDto[]>> {
    return db.transaction(async (tx) => {
      const productsCheck = await PairingItems.validateProducts(
        configId,
        input.items.flatMap((pairing) =>
          pairing.items.map((item) => item.productId)
        ),
        tx
      );
      if (!productsCheck.isSuccess) return productsCheck;

      const baseSortOrder = await MenuPairingRepository.nextSortOrder(
        configId,
        tx
      );
      const pairingValues: InsertMenuPairingValues[] = input.items.map(
        (item, index) => ({
          configId,
          nameEn: item.nameEn,
          nameAr: item.nameAr,
          price: item.price,
          discount: item.discount,
          isAvailable: item.isAvailable,
          sortOrder: baseSortOrder + index,
        })
      );

      const createdPairings = await MenuPairingRepository.insertMany(
        pairingValues,
        tx
      );
      const synced = await PairingItems.sync(
        configId,
        createdPairings.map((row, index) => ({
          pairingId: row.id,
          items: input.items[index].items,
        })),
        { isNew: true },
        tx
      );

      await MenuConfigRepository.touch(configId, tx);

      return Result.ok(PairingAssembler.assemble(createdPairings, synced.rows));
    });
  }

  static async update(
    configId: number,
    id: number,
    input: UpdateMenuPairingInput
  ): Promise<Result<MenuPairingDto>> {
    const batch = await MenuPairingService.updateMany(configId, {
      items: [{ id, ...input }],
    });
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async updateMany(
    configId: number,
    input: UpdateManyMenuPairingsInput
  ): Promise<Result<MenuPairingDto[]>> {
    return db.transaction(async (tx) => {
      const ids = input.items.map((item) => item.id);
      const existingById = new Map<number, MenuPairing>();
      if (ids.length === 1) {
        const row = await MenuPairingRepository.getById(configId, ids[0], tx);
        if (row) existingById.set(row.id, row);
      } else {
        const rows = await MenuPairingRepository.list(configId, tx);
        for (const row of rows) existingById.set(row.id, row);
      }

      for (const id of ids) {
        if (!existingById.has(id)) {
          return Result.fail(
            MenuPairingErrors.PairingNotFound,
            `pairing ${id} not found for configId=${configId}`
          );
        }
      }

      const pricingCheck = MenuPairingService.validatePricing(
        input.items,
        existingById
      );
      if (!pricingCheck.isSuccess) return pricingCheck;

      const productsCheck = await PairingItems.validateProducts(
        configId,
        input.items.flatMap((pairing) =>
          pairing.items ? pairing.items.map((item) => item.productId) : []
        ),
        tx
      );
      if (!productsCheck.isSuccess) return productsCheck;

      const scalarEntries: UpdateMenuPairingEntry[] = [];
      for (const item of input.items) {
        const patch = MenuPairingService.buildScalarPatch(
          existingById.get(item.id)!,
          item
        );
        if (Object.keys(patch).length > 0) {
          scalarEntries.push({ id: item.id, patch });
        }
      }

      const updatedById = new Map<number, MenuPairing>();
      if (scalarEntries.length > 0) {
        const updatedRows = await MenuPairingRepository.updateMany(
          configId,
          scalarEntries,
          tx
        );
        for (const row of updatedRows) updatedById.set(row.id, row);
        for (const entry of scalarEntries) {
          if (!updatedById.has(entry.id)) {
            return Result.fail(
              MenuPairingErrors.PairingNotFound,
              `pairing ${entry.id} vanished before update for configId=${configId}`
            );
          }
        }
      }

      const finalPairings = input.items.map(
        (item) => updatedById.get(item.id) ?? existingById.get(item.id)!
      );

      const synced = await PairingItems.sync(
        configId,
        input.items.map((item) => ({
          pairingId: item.id,
          items: item.items,
        })),
        { isNew: false },
        tx
      );

      if (scalarEntries.length > 0 || synced.changed) {
        await MenuConfigRepository.touch(configId, tx);
      }

      return Result.ok(PairingAssembler.assemble(finalPairings, synced.rows));
    });
  }

  static async delete(configId: number, id: number): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const deleted = await MenuPairingRepository.delete(configId, id, tx);
      if (!deleted) {
        return Result.fail(
          MenuPairingErrors.PairingNotFound,
          `pairing ${id} not found for configId=${configId}`
        );
      }
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok();
    });
  }

  static async deleteMany(
    configId: number,
    ids: readonly number[]
  ): Promise<Result<{ deleted: number }>> {
    return db.transaction(async (tx) => {
      const deleted = await MenuPairingRepository.deleteMany(configId, ids, tx);
      if (deleted > 0) {
        await MenuConfigRepository.touch(configId, tx);
      }

      return Result.ok({ deleted });
    });
  }

  static async reorder(
    configId: number,
    input: ReorderMenuPairingsInput
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const rows = await MenuPairingRepository.list(configId, tx);
      const existing = new Set(rows.map((row) => row.id));
      if (
        input.ids.length !== existing.size ||
        !input.ids.every((id) => existing.has(id))
      ) {
        return Result.fail(
          MenuPairingErrors.InvalidIds,
          `invalid pairing reorder ids for configId=${configId}`
        );
      }

      const alreadyOrdered = rows.every(
        (row, index) => row.id === input.ids[index] && row.sortOrder === index
      );
      if (alreadyOrdered) {
        return Result.ok();
      }

      await MenuPairingRepository.reorder(configId, input.ids, tx);
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok();
    });
  }

  private static validatePricing(
    items: readonly UpdateMenuPairingItemInput[],
    existingById: ReadonlyMap<number, MenuPairing>
  ): Result<void> {
    for (const item of items) {
      const current = existingById.get(item.id)!;
      const nextPrice = item.price ?? current.price;
      const nextDiscount = item.discount ?? current.discount;
      if (nextDiscount > nextPrice) {
        return Result.fail(
          MenuPairingErrors.DiscountExceedsPrice,
          `discount ${nextDiscount} exceeds price ${nextPrice} for pairing ${item.id}`
        );
      }
    }
    return Result.ok();
  }

  private static buildScalarPatch(
    current: MenuPairing,
    item: UpdateMenuPairingItemInput
  ): UpdateMenuPairingPatch {
    const patch: UpdateMenuPairingPatch = {};
    if (item.nameEn !== undefined && item.nameEn !== current.nameEn) {
      patch.nameEn = item.nameEn;
    }
    if (item.nameAr !== undefined && item.nameAr !== current.nameAr) {
      patch.nameAr = item.nameAr;
    }
    if (item.price !== undefined && item.price !== current.price) {
      patch.price = item.price;
    }
    if (item.discount !== undefined && item.discount !== current.discount) {
      patch.discount = item.discount;
    }
    if (
      item.isAvailable !== undefined &&
      item.isAvailable !== current.isAvailable
    ) {
      patch.isAvailable = item.isAvailable;
    }
    return patch;
  }
}
