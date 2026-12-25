import { Result } from "../../../common/returns.ts";
import { db, type DbExecutor } from "../../../lib/db.ts";
import type { MenuPairingItem } from "../../../models/menu/pairing-items.ts";
import type { MenuPairing } from "../../../models/menu/pairings.ts";
import { MenuConfigRepository } from "../../../repositories/menu/config.ts";
import {
  MenuPairingItemRepository,
  type InsertMenuPairingItemValues,
  type UpdateMenuPairingItemEntry,
  type UpdateMenuPairingItemPatch,
} from "../../../repositories/menu/pairing-items.ts";
import {
  MenuPairingRepository,
  type UpdateMenuPairingPatch,
} from "../../../repositories/menu/pairings.ts";
import { MenuProductRepository } from "../../../repositories/menu/products.ts";
import type { DeletedCountDto } from "../dtos/read/_helpers.ts";
import {
  toMenuPairing,
  toMenuPairingItem,
  type MenuPairingDto,
  type MenuPairingItemDto,
} from "../dtos/read/pairings.ts";
import type { DeleteIdsInput } from "../dtos/write/_helpers.ts";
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

export class MenuPairingService {
  static async list(clientId: string): Promise<Result<MenuPairingDto[]>> {
    const [hasConfig, pairings, items] = await Promise.all([
      MenuConfigRepository.exists(clientId),
      MenuPairingRepository.listByConfig(clientId),
      MenuPairingItemRepository.listByConfig(clientId),
    ]);
    if (!hasConfig) {
      return Result.fail(
        MenuPairingErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    return Result.ok(PairingAssembler.assembleFull(pairings, items));
  }

  static async getById(
    clientId: string,
    id: number
  ): Promise<Result<MenuPairingDto>> {
    const row = await MenuPairingRepository.getById(clientId, id);
    if (!row) {
      return Result.fail(
        MenuPairingErrors.PairingNotFound,
        `pairing ${id} not found for clientId=${clientId}`
      );
    }

    return Result.ok(await PairingAssembler.loadFullPairing(row));
  }

  static async create(
    clientId: string,
    input: CreateMenuPairingInput
  ): Promise<Result<MenuPairingDto>> {
    const batch = await MenuPairingService.createMany(clientId, {
      items: [input],
    });
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async createMany(
    clientId: string,
    input: CreateManyMenuPairingsInput
  ): Promise<Result<MenuPairingDto[]>> {
    return db.transaction(async (tx) => {
      const validator = new PairingValidator(clientId, tx);

      const menuCheck = await validator.validateMenuExists();
      if (!menuCheck.isSuccess) return menuCheck;

      const productsCheck = await PairingItems.validateProductsExist(
        clientId,
        input.items.flatMap((pairing) =>
          pairing.items.map((item) => item.productId)
        ),
        tx
      );
      if (!productsCheck.isSuccess) return productsCheck;

      const baseSortOrder = await MenuPairingRepository.nextSortOrder(
        clientId,
        tx
      );
      const createdPairings = await MenuPairingRepository.insertMany(
        input.items.map((item, index) => ({
          configId: clientId,
          price: item.price,
          discount: item.discount,
          sortOrder: baseSortOrder + index,
        })),
        tx
      );

      const createdItems = await PairingItems.insertForPairings(
        createdPairings,
        input.items,
        tx
      );
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok(
        PairingAssembler.assembleFull(createdPairings, createdItems)
      );
    });
  }

  static async update(
    clientId: string,
    id: number,
    input: UpdateMenuPairingInput
  ): Promise<Result<MenuPairingDto>> {
    const batch = await MenuPairingService.updateMany(clientId, {
      items: [{ id, ...input }],
    });
    return batch.isSuccess ? Result.ok(batch.value[0]) : batch;
  }

  static async updateMany(
    clientId: string,
    input: UpdateManyMenuPairingsInput
  ): Promise<Result<MenuPairingDto[]>> {
    return db.transaction(async (tx) => {
      const existingById = new Map<number, MenuPairing>();
      if (input.items.length === 1) {
        const row = await MenuPairingRepository.getById(
          clientId,
          input.items[0].id,
          tx
        );
        if (row) existingById.set(row.id, row);
      } else {
        const rows = await MenuPairingRepository.listByConfig(clientId, tx);
        for (const row of rows) existingById.set(row.id, row);
      }

      const validator = new PairingValidator(clientId, tx);

      const existenceCheck = validator.validatePairingsExist(
        input.items.map((item) => item.id),
        existingById
      );
      if (!existenceCheck.isSuccess) return existenceCheck;

      const pricingCheck = validator.validatePricing(input.items, existingById);
      if (!pricingCheck.isSuccess) return pricingCheck;

      const productsCheck = await PairingItems.validateProductsExist(
        clientId,
        input.items.flatMap((pairing) =>
          pairing.items ? pairing.items.map((item) => item.productId) : []
        ),
        tx
      );
      if (!productsCheck.isSuccess) return productsCheck;

      const results: MenuPairingDto[] = [];
      let anyChanged = false;

      for (const item of input.items) {
        const current = existingById.get(item.id)!;
        const patch: UpdateMenuPairingPatch = {};

        if (item.price !== undefined && item.price !== current.price) {
          patch.price = item.price;
        }
        if (item.discount !== undefined && item.discount !== current.discount) {
          patch.discount = item.discount;
        }

        let pairingRow = current;
        if (Object.keys(patch).length > 0) {
          const updated = await MenuPairingRepository.update(
            clientId,
            item.id,
            patch,
            tx
          );
          if (!updated) {
            return Result.fail(
              MenuPairingErrors.PairingNotFound,
              `pairing ${item.id} vanished before update for clientId=${clientId}`
            );
          }
          pairingRow = updated;
          anyChanged = true;
        }

        const itemsRes = await PairingItems.sync(item.id, item.items, tx);
        if (itemsRes.changed) anyChanged = true;

        results.push(
          toMenuPairing(pairingRow, itemsRes.rows.map(toMenuPairingItem))
        );
      }

      if (anyChanged) {
        await MenuConfigRepository.touch(clientId, tx);
      }

      return Result.ok(results);
    });
  }

  static async delete(clientId: string, id: number): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const deleted = await MenuPairingRepository.delete(clientId, id, tx);
      if (!deleted) {
        return Result.fail(
          MenuPairingErrors.PairingNotFound,
          `pairing ${id} not found for clientId=${clientId}`
        );
      }
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok();
    });
  }

  static async deleteMany(
    clientId: string,
    input: DeleteIdsInput
  ): Promise<Result<DeletedCountDto>> {
    return db.transaction(async (tx) => {
      const validator = new PairingValidator(clientId, tx);
      const menuCheck = await validator.validateMenuExists();
      if (!menuCheck.isSuccess) return menuCheck;

      const deleted = await MenuPairingRepository.deleteMany(
        clientId,
        input.ids,
        tx
      );
      if (deleted > 0) {
        await MenuConfigRepository.touch(clientId, tx);
      }

      return Result.ok({ deleted });
    });
  }

  static async reorder(
    clientId: string,
    input: ReorderMenuPairingsInput
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const validator = new PairingValidator(clientId, tx);

      const menuCheck = await validator.validateMenuExists();
      if (!menuCheck.isSuccess) return menuCheck;

      const rows = await MenuPairingRepository.listByConfig(clientId, tx);
      const orderCheck = validator.validateOrderPermutation(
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

      await MenuPairingRepository.reorder(clientId, input.ids, tx);
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok();
    });
  }
}

class PairingItems {
  static async validateProductsExist(
    clientId: string,
    productIds: readonly number[],
    tx: DbExecutor
  ): Promise<Result<void>> {
    const uniqueIds = [...new Set(productIds)];
    if (uniqueIds.length === 0) return Result.ok();

    const exists = await MenuProductRepository.existByIds(
      clientId,
      uniqueIds,
      tx
    );
    if (!exists) {
      return Result.fail(
        MenuPairingErrors.ProductNotFound,
        `pairing product not found for clientId=${clientId}`
      );
    }

    return Result.ok();
  }

  static async insertForPairings(
    createdPairings: readonly MenuPairing[],
    inputs: readonly CreateMenuPairingInput[],
    tx: DbExecutor
  ): Promise<MenuPairingItem[]> {
    const values: InsertMenuPairingItemValues[] = [];
    for (let i = 0; i < createdPairings.length; i++) {
      const pairingId = createdPairings[i].id;
      inputs[i].items.forEach((item, sortOrder) => {
        values.push({
          pairingId,
          productId: item.productId,
          quantity: item.quantity,
          sortOrder,
        });
      });
    }

    return MenuPairingItemRepository.insertMany(values, tx);
  }

  static async sync(
    pairingId: number,
    nextItems: readonly MenuPairingItemInput[] | undefined,
    tx: DbExecutor
  ): Promise<{ rows: MenuPairingItem[]; changed: boolean }> {
    const current = await MenuPairingItemRepository.listByPairing(
      pairingId,
      tx
    );
    if (nextItems === undefined) {
      return { rows: current, changed: false };
    }

    const currentByProduct = new Map(
      current.map((row) => [row.productId, row])
    );
    const nextProductIds = new Set(nextItems.map((item) => item.productId));
    const toDeleteProductIds = current
      .filter((row) => !nextProductIds.has(row.productId))
      .map((row) => row.productId);
    const toUpdate: UpdateMenuPairingItemEntry[] = [];
    const toInsert: InsertMenuPairingItemValues[] = [];

    nextItems.forEach((item, sortOrder) => {
      const prev = currentByProduct.get(item.productId);
      if (prev) {
        const patch: UpdateMenuPairingItemPatch = {};
        if (item.quantity !== prev.quantity) patch.quantity = item.quantity;
        if (sortOrder !== prev.sortOrder) patch.sortOrder = sortOrder;
        if (Object.keys(patch).length > 0) {
          toUpdate.push({ productId: item.productId, patch });
        }
      } else {
        toInsert.push({
          pairingId,
          productId: item.productId,
          quantity: item.quantity,
          sortOrder,
        });
      }
    });

    if (
      toDeleteProductIds.length === 0 &&
      toUpdate.length === 0 &&
      toInsert.length === 0
    ) {
      return { rows: current, changed: false };
    }

    if (toDeleteProductIds.length > 0) {
      await MenuPairingItemRepository.deleteMany(
        pairingId,
        toDeleteProductIds,
        tx
      );
    }
    if (toUpdate.length > 0) {
      await MenuPairingItemRepository.updateMany(pairingId, toUpdate, tx);
    }
    if (toInsert.length > 0) {
      await MenuPairingItemRepository.insertMany(toInsert, tx);
    }

    const rows = await MenuPairingItemRepository.listByPairing(pairingId, tx);
    return { rows, changed: true };
  }

  static groupByPairing(
    rows: readonly MenuPairingItem[]
  ): Map<number, MenuPairingItemDto[]> {
    const map = new Map<number, MenuPairingItemDto[]>();
    for (const row of rows) {
      const list = map.get(row.pairingId) ?? [];
      list.push(toMenuPairingItem(row));
      map.set(row.pairingId, list);
    }
    return map;
  }
}

class PairingValidator {
  private readonly clientId: string;
  private readonly tx: DbExecutor;

  constructor(clientId: string, tx: DbExecutor) {
    this.clientId = clientId;
    this.tx = tx;
  }

  async validateMenuExists(): Promise<Result<void>> {
    const hasConfig = await MenuConfigRepository.exists(this.clientId, this.tx);
    if (!hasConfig) {
      return Result.fail(
        MenuPairingErrors.MenuNotFound,
        `menu config not found for clientId=${this.clientId}`
      );
    }
    return Result.ok();
  }

  validatePairingsExist(
    ids: readonly number[],
    existingById: ReadonlyMap<number, MenuPairing>
  ): Result<void> {
    for (const id of ids) {
      if (!existingById.has(id)) {
        return Result.fail(
          MenuPairingErrors.PairingNotFound,
          `pairing ${id} not found for clientId=${this.clientId}`
        );
      }
    }
    return Result.ok();
  }

  validatePricing(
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

  validateOrderPermutation(
    submittedIds: readonly number[],
    existingIds: readonly number[]
  ): Result<void> {
    if (submittedIds.length !== existingIds.length) {
      return Result.fail(
        MenuPairingErrors.InvalidIds,
        `invalid pairing reorder ids for clientId=${this.clientId}`
      );
    }

    const existing = new Set(existingIds);
    const seen = new Set<number>();
    for (const id of submittedIds) {
      if (!existing.has(id) || seen.has(id)) {
        return Result.fail(
          MenuPairingErrors.InvalidIds,
          `invalid pairing reorder ids for clientId=${this.clientId}`
        );
      }
      seen.add(id);
    }

    return Result.ok();
  }
}

class PairingAssembler {
  static assembleFull(
    pairings: readonly MenuPairing[],
    items: readonly MenuPairingItem[]
  ): MenuPairingDto[] {
    const itemsByPairing = PairingItems.groupByPairing(items);
    return pairings.map((pairing) =>
      toMenuPairing(pairing, itemsByPairing.get(pairing.id) ?? [])
    );
  }

  static async loadFullPairing(
    pairing: MenuPairing,
    tx: DbExecutor = db
  ): Promise<MenuPairingDto> {
    const items = await MenuPairingItemRepository.listByPairing(pairing.id, tx);
    return toMenuPairing(pairing, items.map(toMenuPairingItem));
  }
}
