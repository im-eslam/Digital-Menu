import { fail, ok, type Result } from "../../../common/result.ts";
import { db } from "../../../lib/db.ts";
import type {
  MenuAddOnDto,
  MenuProductAddOnDto,
} from "../dtos/menu-read-dto.ts";
import type {
  CreateAddonInput,
  DeleteAddonResponseDto,
  LinkProductAddonInput,
  ReorderProductAddonsInput,
  UpdateAddonInput,
} from "../dtos/menu-write-dto.ts";
import { MenuErrors } from "../errors.ts";
import { isExactIdPermutation, isUniqueViolation } from "./helpers.ts";
import {
  MenuRepository,
  type AddonRow,
  type ProductAddonRow,
} from "./repository.ts";

export class MenuAddonService {
  static async listAddons(clientId: string): Promise<Result<MenuAddOnDto[]>> {
    const [hasConfig, rows] = await Promise.all([
      MenuRepository.configExists(clientId),
      MenuRepository.listAddons(clientId),
    ]);
    if (!hasConfig) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientId}`
      );
    }

    return ok(rows.map(MenuAddonService.toAddonDto));
  }

  static async createAddon(
    clientId: string,
    input: CreateAddonInput
  ): Promise<Result<MenuAddOnDto>> {
    return db.transaction(async (tx) => {
      if (!(await MenuRepository.configExists(clientId, tx))) {
        return fail(
          MenuErrors.MenuNotFound,
          `menu config not found for client ${clientId}`
        );
      }

      const created = await MenuRepository.insertAddon(
        {
          clientId,
          nameEn: input.nameEn,
          nameAr: input.nameAr,
          price: input.price,
        },
        tx
      );
      await MenuRepository.touchConfig(clientId, tx);

      return ok(MenuAddonService.toAddonDto(created));
    });
  }

  static async updateAddon(
    clientId: string,
    id: number,
    input: UpdateAddonInput
  ): Promise<Result<MenuAddOnDto>> {
    return db.transaction(async (tx) => {
      const updated = await MenuRepository.updateAddon(
        clientId,
        id,
        {
          nameEn: input.nameEn,
          nameAr: input.nameAr,
          price: input.price,
        },
        tx
      );
      if (!updated) {
        return fail(
          MenuErrors.AddonNotFound,
          `addon ${id} not found for client ${clientId}`
        );
      }

      await MenuRepository.touchConfig(clientId, tx);
      return ok(MenuAddonService.toAddonDto(updated));
    });
  }

  static async deleteAddon(
    clientId: string,
    id: number
  ): Promise<Result<DeleteAddonResponseDto>> {
    return db.transaction(async (tx) => {
      const existing = await MenuRepository.findAddon(clientId, id, tx);
      if (!existing) {
        return fail(
          MenuErrors.AddonNotFound,
          `addon ${id} not found for client ${clientId}`
        );
      }

      const productCount = await MenuRepository.countProductsUsingAddon(
        clientId,
        id,
        tx
      );
      const deleted = await MenuRepository.deleteAddon(clientId, id, tx);
      await MenuRepository.touchConfig(clientId, tx);

      return ok({ deleted, productCount });
    });
  }

  static async linkProductAddon(
    clientId: string,
    productId: number,
    input: LinkProductAddonInput
  ): Promise<Result<MenuProductAddOnDto>> {
    try {
      return await db.transaction(async (tx) => {
        const product = await MenuRepository.findProduct(
          clientId,
          productId,
          tx
        );
        if (!product) {
          return fail(
            MenuErrors.ProductNotFound,
            `product ${productId} not found for client ${clientId}`
          );
        }
        const addon = await MenuRepository.findAddon(
          clientId,
          input.addonId,
          tx
        );
        if (!addon) {
          return fail(
            MenuErrors.AddonNotFound,
            `addon ${input.addonId} not found for client ${clientId}`
          );
        }

        const existingLink = await MenuRepository.findProductAddon(
          productId,
          input.addonId,
          tx
        );
        if (existingLink) {
          return fail(
            MenuErrors.AddonAlreadyLinked,
            `addon ${input.addonId} already linked to product ${productId}`
          );
        }

        const sortOrder = await MenuRepository.nextProductAddonSortOrder(
          productId,
          tx
        );
        const created = await MenuRepository.insertProductAddon(
          {
            productId,
            addonId: input.addonId,
            isBaristaWay: input.isBaristaWay,
            sortOrder,
          },
          tx
        );
        await MenuRepository.touchConfig(clientId, tx);

        return ok(MenuAddonService.toProductAddonDto(created));
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return fail(
          MenuErrors.AddonAlreadyLinked,
          `addon ${input.addonId} already linked to product ${productId}`
        );
      }
      throw error;
    }
  }

  static async unlinkProductAddon(
    clientId: string,
    productId: number,
    addonId: number
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      const product = await MenuRepository.findProduct(clientId, productId, tx);
      if (!product) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${productId} not found for client ${clientId}`
        );
      }

      const deleted = await MenuRepository.deleteProductAddon(
        productId,
        addonId,
        tx
      );
      if (deleted === 0) {
        return fail(
          MenuErrors.AddonNotFound,
          `addon ${addonId} not linked to product ${productId}`
        );
      }

      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  static async reorderProductAddons(
    clientId: string,
    productId: number,
    input: ReorderProductAddonsInput
  ): Promise<Result> {
    return db.transaction(async (tx) => {
      const product = await MenuRepository.findProduct(clientId, productId, tx);
      if (!product) {
        return fail(
          MenuErrors.ProductNotFound,
          `product ${productId} not found for client ${clientId}`
        );
      }

      const existingIds = await MenuRepository.listProductAddonIds(
        productId,
        tx
      );
      if (!isExactIdPermutation(input.addonIds, existingIds)) {
        return fail(
          MenuErrors.InvalidIds,
          `invalid addon reorder ids for product ${productId}`
        );
      }

      await MenuRepository.reorderProductAddons(productId, input.addonIds, tx);
      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  private static toAddonDto(row: AddonRow): MenuAddOnDto {
    return {
      id: row.id,
      name: { en: row.nameEn, ar: row.nameAr },
      price: row.price,
    };
  }

  private static toProductAddonDto(row: ProductAddonRow): MenuProductAddOnDto {
    return {
      id: row.addonId,
      isBaristaWay: row.isBaristaWay,
    };
  }
}
