import { Result } from "../../../common/returns.ts";
import { db } from "../../../lib/db.ts";
import {
  MenuCategoryRepository,
  type UpdateMenuCategoryPatch,
} from "../../../repositories/menu/categories.ts";
import { MenuConfigRepository } from "../../../repositories/menu/config.ts";
import {
  toMenuCategory,
  type MenuCategoryDto,
} from "../dtos/read/categories.ts";
import type {
  CreateMenuCategoryInput,
  ReorderMenuCategoriesInput,
  UpdateMenuCategoryInput,
} from "../dtos/write/categories.ts";
import { MenuCategoryErrors } from "../errors/categories.ts";
import { isExactIdPermutation } from "./_helpers.ts";

export class MenuCategoryService {
  static async list(clientId: string): Promise<Result<MenuCategoryDto[]>> {
    const [hasConfig, rows] = await Promise.all([
      MenuConfigRepository.exists(clientId),
      MenuCategoryRepository.listByConfig(clientId),
    ]);
    if (!hasConfig) {
      return Result.fail(
        MenuCategoryErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    return Result.ok(rows.map(toMenuCategory));
  }

  static async getById(
    clientId: string,
    id: number
  ): Promise<Result<MenuCategoryDto>> {
    const row = await MenuCategoryRepository.getById(clientId, id);
    if (!row) {
      return Result.fail(
        MenuCategoryErrors.CategoryNotFound,
        `category ${id} not found for clientId=${clientId}`
      );
    }

    return Result.ok(toMenuCategory(row));
  }

  static async create(
    clientId: string,
    input: CreateMenuCategoryInput
  ): Promise<Result<MenuCategoryDto>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuCategoryErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const nameTaken = await MenuCategoryRepository.isNameTaken(
        clientId,
        { nameEn: input.nameEn, nameAr: input.nameAr },
        tx
      );
      if (nameTaken) {
        return Result.fail(
          MenuCategoryErrors.CategoryNameTaken,
          `category name already taken for clientId=${clientId}`
        );
      }

      const sortOrder = await MenuCategoryRepository.nextSortOrder(
        clientId,
        tx
      );
      const created = await MenuCategoryRepository.insert(
        {
          configId: clientId,
          nameEn: input.nameEn,
          nameAr: input.nameAr,
          sortOrder,
        },
        tx
      );
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok(toMenuCategory(created));
    });
  }

  static async update(
    clientId: string,
    id: number,
    input: UpdateMenuCategoryInput
  ): Promise<Result<MenuCategoryDto>> {
    return db.transaction(async (tx) => {
      const current = await MenuCategoryRepository.getById(clientId, id, tx);
      if (!current) {
        return Result.fail(
          MenuCategoryErrors.CategoryNotFound,
          `category ${id} not found for clientId=${clientId}`
        );
      }

      const patch: UpdateMenuCategoryPatch = {};
      if (input.nameEn !== undefined && input.nameEn !== current.nameEn) {
        patch.nameEn = input.nameEn;
      }
      if (input.nameAr !== undefined && input.nameAr !== current.nameAr) {
        patch.nameAr = input.nameAr;
      }
      if (Object.keys(patch).length === 0) {
        return Result.ok(toMenuCategory(current));
      }

      const nameTaken = await MenuCategoryRepository.isNameTaken(
        clientId,
        { nameEn: patch.nameEn, nameAr: patch.nameAr, excludeId: current.id },
        tx
      );
      if (nameTaken) {
        return Result.fail(
          MenuCategoryErrors.CategoryNameTaken,
          `category name already taken for clientId=${clientId}`
        );
      }

      const updated = await MenuCategoryRepository.update(
        clientId,
        id,
        patch,
        tx
      );
      if (!updated) {
        return Result.fail(
          MenuCategoryErrors.CategoryNotFound,
          `category ${id} vanished before update for clientId=${clientId}`
        );
      }
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok(toMenuCategory(updated));
    });
  }

  static async delete(clientId: string, id: number): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const deleted = await MenuCategoryRepository.delete(clientId, id, tx);
      if (!deleted) {
        return Result.fail(
          MenuCategoryErrors.CategoryNotFound,
          `category ${id} not found for clientId=${clientId}`
        );
      }
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok();
    });
  }

  static async reorder(
    clientId: string,
    input: ReorderMenuCategoriesInput
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuCategoryErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const rows = await MenuCategoryRepository.listByConfig(clientId, tx);
      const existingIds = rows.map((row) => row.id);
      if (!isExactIdPermutation(input.ids, existingIds)) {
        return Result.fail(
          MenuCategoryErrors.InvalidIds,
          `invalid category reorder ids for clientId=${clientId}`
        );
      }

      const alreadyOrdered = rows.every(
        (row, index) => row.id === input.ids[index] && row.sortOrder === index
      );
      if (alreadyOrdered) {
        return Result.ok();
      }

      await MenuCategoryRepository.reorder(clientId, input.ids, tx);
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok();
    });
  }
}
