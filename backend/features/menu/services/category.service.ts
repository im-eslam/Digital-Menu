import { fail, ok, type Result } from "../../../common/result.ts";
import { db } from "../../../lib/db.ts";
import type { MenuCategoryDto } from "../dtos/menu-read-dto.ts";
import type {
  CreateCategoryInput,
  DeleteCategoryResponseDto,
  ReorderIdsInput,
  UpdateCategoryInput,
} from "../dtos/menu-write-dto.ts";
import { MenuErrors } from "../errors.ts";
import { isExactIdPermutation } from "./helpers.ts";
import { MenuRepository, type CategoryRow } from "./repository.ts";

export class MenuCategoryService {
  static async listCategories(
    clientId: string
  ): Promise<Result<MenuCategoryDto[]>> {
    const [hasConfig, rows] = await Promise.all([
      MenuRepository.configExists(clientId),
      MenuRepository.listCategories(clientId),
    ]);
    if (!hasConfig) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientId}`
      );
    }

    return ok(rows.map(MenuCategoryService.toCategoryDto));
  }

  static async createCategory(
    clientId: string,
    input: CreateCategoryInput
  ): Promise<Result<MenuCategoryDto>> {
    return db.transaction(async (tx) => {
      if (!(await MenuRepository.configExists(clientId, tx))) {
        return fail(
          MenuErrors.MenuNotFound,
          `menu config not found for client ${clientId}`
        );
      }

      const sortOrder = await MenuRepository.nextCategorySortOrder(
        clientId,
        tx
      );
      const created = await MenuRepository.insertCategory(
        {
          clientId,
          nameEn: input.nameEn,
          nameAr: input.nameAr,
          sortOrder,
        },
        tx
      );
      await MenuRepository.touchConfig(clientId, tx);

      return ok(MenuCategoryService.toCategoryDto(created));
    });
  }

  static async updateCategory(
    clientId: string,
    id: number,
    input: UpdateCategoryInput
  ): Promise<Result<MenuCategoryDto>> {
    return db.transaction(async (tx) => {
      const updated = await MenuRepository.updateCategory(
        clientId,
        id,
        {
          nameEn: input.nameEn,
          nameAr: input.nameAr,
        },
        tx
      );
      if (!updated) {
        return fail(
          MenuErrors.CategoryNotFound,
          `category ${id} not found for client ${clientId}`
        );
      }

      await MenuRepository.touchConfig(clientId, tx);
      return ok(MenuCategoryService.toCategoryDto(updated));
    });
  }

  static async deleteCategory(
    clientId: string,
    id: number
  ): Promise<Result<DeleteCategoryResponseDto>> {
    return db.transaction(async (tx) => {
      const existing = await MenuRepository.findCategory(clientId, id, tx);
      if (!existing) {
        return fail(
          MenuErrors.CategoryNotFound,
          `category ${id} not found for client ${clientId}`
        );
      }

      const productCount = await MenuRepository.countProductsInCategory(
        clientId,
        id,
        tx
      );
      const deleted = await MenuRepository.deleteCategory(clientId, id, tx);
      await MenuRepository.touchConfig(clientId, tx);

      return ok({ deleted, productCount });
    });
  }

  static async reorderCategories(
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

      const existingIds = await MenuRepository.listCategoryIds(clientId, tx);
      if (!isExactIdPermutation(input.ids, existingIds)) {
        return fail(
          MenuErrors.InvalidIds,
          `invalid category reorder ids for client ${clientId}`
        );
      }

      await MenuRepository.reorderCategories(clientId, input.ids, tx);
      await MenuRepository.touchConfig(clientId, tx);
      return ok();
    });
  }

  private static toCategoryDto(row: CategoryRow): MenuCategoryDto {
    return {
      id: row.id,
      name: { en: row.nameEn, ar: row.nameAr },
      products: [],
    };
  }
}
