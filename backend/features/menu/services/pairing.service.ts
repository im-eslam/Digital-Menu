import { fail, ok, type Result } from "../../../common/result.ts";
import { db } from "../../../lib/db.ts";
import type { MenuPairingDto } from "../dtos/menu-read-dto.ts";
import type {
  AddPairingItemInput,
  CreatePairingInput,
  ReorderIdsInput,
  ReorderProductIdsInput,
  UpdatePairingInput,
} from "../dtos/menu-write-dto.ts";
import { MenuErrors } from "../errors.ts";
import { isExactIdPermutation, isUniqueViolation } from "./helpers.ts";
import {
  MenuRepository,
  type PairingItemRow,
  type PairingRow,
} from "./repository.ts";

export class MenuPairingService {
  static async listPairings(
    clientId: string
  ): Promise<Result<MenuPairingDto[]>> {
    const [hasConfig, pairings, items] = await Promise.all([
      MenuRepository.configExists(clientId),
      MenuRepository.listPairings(clientId),
      MenuRepository.listPairingItemsForClient(clientId),
    ]);
    if (!hasConfig) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientId}`
      );
    }

    const itemsByPairing = new Map<number, number[]>();
    for (const item of items) {
      const list = itemsByPairing.get(item.pairingId) ?? [];
      list.push(item.productId);
      itemsByPairing.set(item.pairingId, list);
    }

    return ok(
      pairings.map((row) =>
        MenuPairingService.toPairingDto(row, itemsByPairing.get(row.id) ?? [])
      )
    );
  }

  static async createPairing(
    clientId: string,
    input: CreatePairingInput
  ): Promise<Result<MenuPairingDto>> {
    if (input.discount > input.price) {
      return fail(
        MenuErrors.DiscountExceedsPrice,
        `discount ${input.discount} exceeds price ${input.price}`
      );
    }

    const uniqueItems = new Set(input.items);
    if (uniqueItems.size !== input.items.length) {
      return fail(
        MenuErrors.InvalidIds,
        `duplicate product ids in pairing items for client ${clientId}`
      );
    }

    return db.transaction(async (tx) => {
      if (!(await MenuRepository.configExists(clientId, tx))) {
        return fail(
          MenuErrors.MenuNotFound,
          `menu config not found for client ${clientId}`
        );
      }

      const matchedCount = await MenuRepository.countClientProductsByIds(
        clientId,
        input.items,
        tx
      );
      if (matchedCount !== input.items.length) {
        return fail(
          MenuErrors.ProductNotFound,
          `one or more pairing product ids do not belong to client ${clientId}`
        );
      }

      const sortOrder = await MenuRepository.nextPairingSortOrder(clientId, tx);
      const created = await MenuRepository.insertPairing(
        {
          clientId,
          price: input.price,
          discount: input.discount,
          sortOrder,
        },
        tx
      );

      await MenuRepository.insertPairingItems(
        input.items.map((productId, index) => ({
          pairingId: created.id,
          productId,
          sortOrder: index,
        })),
        tx
      );
      await MenuRepository.touchConfig(clientId, tx);

      return ok(MenuPairingService.toPairingDto(created, input.items));
    });
  }

  static async updatePairing(
    clientId: string,
    id: number,
    input: UpdatePairingInput
  ): Promise<Result<MenuPairingDto>> {
    return db.transaction(async (tx) => {
      const current = await MenuRepository.findPairing(clientId, id, tx);
      if (!current) {
        return fail(
          MenuErrors.PairingNotFound,
          `pairing ${id} not found for client ${clientId}`
        );
      }

      const nextPrice = input.price ?? current.price;
      const nextDiscount = input.discount ?? current.discount;
      if (nextDiscount > nextPrice) {
        return fail(
          MenuErrors.DiscountExceedsPrice,
          `discount ${nextDiscount} exceeds price ${nextPrice}`
        );
      }

      const updated = await MenuRepository.updatePairing(
        clientId,
        id,
        {
          price: input.price,
          discount: input.discount,
        },
        tx
      );
      if (!updated) {
        return fail(
          MenuErrors.PairingNotFound,
          `pairing ${id} vanished for client ${clientId}`
        );
      }

      const items = await MenuRepository.listPairingItemProductIds(id, tx);
      await MenuRepository.touchConfig(clientId, tx);

      return ok(MenuPairingService.toPairingDto(updated, items));
    });
  }

  static async deletePairing(clientId: string, id: number): Promise<Result> {
    return db.transaction(async (tx) => {
      const deleted = await MenuRepository.deletePairing(clientId, id, tx);
      if (deleted === 0) {
        return fail(
          MenuErrors.PairingNotFound,
          `pairing ${id} not found for client ${clientId}`
        );
      }

      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  static async reorderPairings(
    clientId: string,
    input: ReorderIdsInput
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      if (!(await MenuRepository.configExists(clientId, tx))) {
        return fail(
          MenuErrors.MenuNotFound,
          `menu config not found for client ${clientId}`
        );
      }

      const existingIds = await MenuRepository.listPairingIds(clientId, tx);
      if (!isExactIdPermutation(input.ids, existingIds)) {
        return fail(
          MenuErrors.InvalidIds,
          `invalid pairing reorder ids for client ${clientId}`
        );
      }

      await MenuRepository.reorderPairings(clientId, input.ids, tx);
      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  static async addPairingItem(
    clientId: string,
    pairingId: number,
    input: AddPairingItemInput
  ): Promise<
    Result<{ pairingId: number; productId: number; sortOrder: number }>
  > {
    try {
      return await db.transaction(async (tx) => {
        const pairing = await MenuRepository.findPairing(
          clientId,
          pairingId,
          tx
        );
        if (!pairing) {
          return fail(
            MenuErrors.PairingNotFound,
            `pairing ${pairingId} not found for client ${clientId}`
          );
        }
        const product = await MenuRepository.findProduct(
          clientId,
          input.productId,
          tx
        );
        if (!product) {
          return fail(
            MenuErrors.ProductNotFound,
            `product ${input.productId} not found for client ${clientId}`
          );
        }

        const existingItem = await MenuRepository.findPairingItem(
          pairingId,
          input.productId,
          tx
        );
        if (existingItem) {
          return fail(
            MenuErrors.PairingItemAlreadyExists,
            `product ${input.productId} already in pairing ${pairingId}`
          );
        }

        const sortOrder = await MenuRepository.nextPairingItemSortOrder(
          pairingId,
          tx
        );
        const created = await MenuRepository.insertPairingItem(
          {
            pairingId,
            productId: input.productId,
            sortOrder,
          },
          tx
        );
        await MenuRepository.touchConfig(clientId, tx);

        return ok(MenuPairingService.toPairingItemDto(created));
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return fail(
          MenuErrors.PairingItemAlreadyExists,
          `product ${input.productId} already in pairing ${pairingId}`
        );
      }
      throw error;
    }
  }

  static async removePairingItem(
    clientId: string,
    pairingId: number,
    productId: number
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      const pairing = await MenuRepository.findPairing(clientId, pairingId, tx);
      if (!pairing) {
        return fail(
          MenuErrors.PairingNotFound,
          `pairing ${pairingId} not found for client ${clientId}`
        );
      }

      const deleted = await MenuRepository.deletePairingItem(
        pairingId,
        productId,
        tx
      );
      if (deleted === 0) {
        return fail(
          MenuErrors.PairingItemNotFound,
          `product ${productId} not found in pairing ${pairingId}`
        );
      }

      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  static async reorderPairingItems(
    clientId: string,
    pairingId: number,
    input: ReorderProductIdsInput
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      const pairing = await MenuRepository.findPairing(clientId, pairingId, tx);
      if (!pairing) {
        return fail(
          MenuErrors.PairingNotFound,
          `pairing ${pairingId} not found for client ${clientId}`
        );
      }

      const existingIds = await MenuRepository.listPairingItemProductIds(
        pairingId,
        tx
      );
      if (!isExactIdPermutation(input.productIds, existingIds)) {
        return fail(
          MenuErrors.InvalidIds,
          `invalid item reorder ids for pairing ${pairingId}`
        );
      }

      await MenuRepository.reorderPairingItems(pairingId, input.productIds, tx);
      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  private static toPairingDto(
    row: PairingRow,
    items: number[]
  ): MenuPairingDto {
    return {
      id: row.id,
      items,
      price: row.price,
      discount: row.discount,
      final: row.final,
    };
  }

  private static toPairingItemDto(row: PairingItemRow): {
    pairingId: number;
    productId: number;
    sortOrder: number;
  } {
    return {
      pairingId: row.pairingId,
      productId: row.productId,
      sortOrder: row.sortOrder,
    };
  }
}
