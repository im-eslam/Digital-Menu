import { randomUUID } from "node:crypto";
import { Result } from "../../../common/returns.ts";
import { db, type DbExecutor } from "../../../lib/db.ts";
import type { MenuCategory } from "../../../models/menu-categories.ts";
import {
  MenuCategoryRepository,
  type UpdateMenuCategoryEntry,
  type UpdateMenuCategoryPatch,
} from "../../../repositories/menu-categories.ts";
import { MenuConfigRepository } from "../../../repositories/menu-config.ts";
import { MenuProductRepository } from "../../../repositories/menu-products.ts";
import {
  toMenuCategory,
  type MenuCategoryDto,
} from "../dtos/read/categories.ts";
import type {
  CreateManyMenuCategoriesInput,
  CreateMenuCategoryInput,
  ReorderMenuCategoriesInput,
  UpdateManyMenuCategoriesInput,
  UpdateMenuCategoryInput,
} from "../dtos/write/categories.ts";
import { MenuCategoryErrors } from "../errors/categories.ts";

export class MenuCategoryService {
  static async list(configId: number): Promise<Result<MenuCategoryDto[]>> {
    const rows = await MenuCategoryRepository.list(configId);
    return Result.ok(rows.map(toMenuCategory));
  }

  static async getById(
    configId: number,
    id: number
  ): Promise<Result<MenuCategoryDto>> {
    const row = await MenuCategoryRepository.getById(configId, id);
    if (!row) {
      return Result.fail(
        MenuCategoryErrors.CategoryNotFound,
        `category ${id} not found for configId=${configId}`
      );
    }

    return Result.ok(toMenuCategory(row));
  }

  static async create(
    configId: number,
    input: CreateMenuCategoryInput
  ): Promise<Result<MenuCategoryDto>> {
    return db.transaction(async (tx) => {
      const nameTaken = await MenuCategoryRepository.isNameTaken(
        configId,
        { nameEn: input.nameEn, nameAr: input.nameAr },
        tx
      );
      if (nameTaken) {
        return Result.fail(
          MenuCategoryErrors.CategoryNameTaken,
          `category name already taken for configId=${configId}`
        );
      }

      const sortOrder = await MenuCategoryRepository.nextSortOrder(
        configId,
        tx
      );
      const created = await MenuCategoryRepository.insert(
        {
          configId,
          nameEn: input.nameEn,
          nameAr: input.nameAr,
          sortOrder,
        },
        tx
      );
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok(toMenuCategory(created));
    });
  }

  static async createMany(
    configId: number,
    input: CreateManyMenuCategoriesInput
  ): Promise<Result<MenuCategoryDto[]>> {
    return db.transaction(async (tx) => {
      const existing = await MenuCategoryRepository.list(configId, tx);
      const takenEn = new Set(
        existing.map((row) => MenuCategoryService.normalizeName(row.nameEn))
      );
      const takenAr = new Set(
        existing.map((row) => MenuCategoryService.normalizeName(row.nameAr))
      );

      for (const item of input.items) {
        const keyEn = MenuCategoryService.normalizeName(item.nameEn);
        const keyAr = MenuCategoryService.normalizeName(item.nameAr);
        if (takenEn.has(keyEn) || takenAr.has(keyAr)) {
          return Result.fail(
            MenuCategoryErrors.CategoryNameTaken,
            `category name already taken for configId=${configId}`
          );
        }
        takenEn.add(keyEn);
        takenAr.add(keyAr);
      }

      const baseSortOrder = await MenuCategoryRepository.nextSortOrder(
        configId,
        tx
      );
      const created = await MenuCategoryRepository.insertMany(
        input.items.map((item, index) => ({
          configId,
          nameEn: item.nameEn,
          nameAr: item.nameAr,
          sortOrder: baseSortOrder + index,
        })),
        tx
      );
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok(created.map(toMenuCategory));
    });
  }

  static async update(
    configId: number,
    id: number,
    input: UpdateMenuCategoryInput
  ): Promise<Result<MenuCategoryDto>> {
    return db.transaction(async (tx) => {
      const current = await MenuCategoryRepository.getById(configId, id, tx);
      if (!current) {
        return Result.fail(
          MenuCategoryErrors.CategoryNotFound,
          `category ${id} not found for configId=${configId}`
        );
      }

      const patch = MenuCategoryService.buildCategoryPatch(current, input);
      if (Object.keys(patch).length === 0) {
        return Result.ok(toMenuCategory(current));
      }

      const nameTaken = await MenuCategoryRepository.isNameTaken(
        configId,
        { nameEn: patch.nameEn, nameAr: patch.nameAr, excludeId: current.id },
        tx
      );
      if (nameTaken) {
        return Result.fail(
          MenuCategoryErrors.CategoryNameTaken,
          `category name already taken for configId=${configId}`
        );
      }

      const updated = await MenuCategoryRepository.update(
        configId,
        id,
        patch,
        tx
      );
      if (!updated) {
        return Result.fail(
          MenuCategoryErrors.CategoryNotFound,
          `category ${id} vanished before update for configId=${configId}`
        );
      }
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok(toMenuCategory(updated));
    });
  }

  static async updateMany(
    configId: number,
    input: UpdateManyMenuCategoriesInput
  ): Promise<Result<MenuCategoryDto[]>> {
    return db.transaction(async (tx) => {
      const existing = await MenuCategoryRepository.list(configId, tx);
      const existingById = new Map(existing.map((row) => [row.id, row]));

      const itemById = new Map(input.items.map((item) => [item.id, item]));
      for (const item of input.items) {
        if (!existingById.has(item.id)) {
          return Result.fail(
            MenuCategoryErrors.CategoryNotFound,
            `category ${item.id} not found for configId=${configId}`
          );
        }
      }

      const takenEn = new Set<string>();
      const takenAr = new Set<string>();
      for (const row of existing) {
        const next = itemById.get(row.id);
        const keyEn = MenuCategoryService.normalizeName(
          next?.nameEn ?? row.nameEn
        );
        const keyAr = MenuCategoryService.normalizeName(
          next?.nameAr ?? row.nameAr
        );
        if (takenEn.has(keyEn) || takenAr.has(keyAr)) {
          return Result.fail(
            MenuCategoryErrors.CategoryNameTaken,
            `category name already taken for configId=${configId}`
          );
        }
        takenEn.add(keyEn);
        takenAr.add(keyAr);
      }

      const entries: UpdateMenuCategoryEntry[] = [];
      for (const item of input.items) {
        const patch = MenuCategoryService.buildCategoryPatch(
          existingById.get(item.id)!,
          item
        );
        if (Object.keys(patch).length > 0) {
          entries.push({ id: item.id, patch });
        }
      }

      if (entries.length === 0) {
        return Result.ok(
          input.items.map((item) => toMenuCategory(existingById.get(item.id)!))
        );
      }

      await MenuCategoryService.stageConflictingNames(
        configId,
        existing,
        entries,
        tx
      );
      const updatedRows = await MenuCategoryRepository.updateMany(
        configId,
        entries,
        tx
      );
      await MenuConfigRepository.touch(configId, tx);

      const updatedById = new Map(updatedRows.map((row) => [row.id, row]));
      return Result.ok(
        input.items.map((item) =>
          toMenuCategory(updatedById.get(item.id) ?? existingById.get(item.id)!)
        )
      );
    });
  }

  static async delete(configId: number, id: number): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      await MenuProductRepository.setUncategorized(configId, id, tx);
      const deleted = await MenuCategoryRepository.delete(configId, id, tx);
      if (!deleted) {
        return Result.fail(
          MenuCategoryErrors.CategoryNotFound,
          `category ${id} not found for configId=${configId}`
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
      await MenuProductRepository.setUncategorized(configId, ids, tx);
      const deleted = await MenuCategoryRepository.deleteMany(
        configId,
        ids,
        tx
      );
      if (deleted > 0) {
        await MenuConfigRepository.touch(configId, tx);
      }

      return Result.ok({ deleted });
    });
  }

  static async reorder(
    configId: number,
    input: ReorderMenuCategoriesInput
  ): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const rows = await MenuCategoryRepository.list(configId, tx);
      const existingIds = new Set(rows.map((row) => row.id));
      const uniqueSubmitted = new Set(input.ids);
      if (
        input.ids.length !== existingIds.size ||
        uniqueSubmitted.size !== existingIds.size ||
        !input.ids.every((id) => existingIds.has(id))
      ) {
        return Result.fail(
          MenuCategoryErrors.InvalidIds,
          `invalid category reorder ids for configId=${configId}`
        );
      }

      const alreadyOrdered = rows.every(
        (row, index) => row.id === input.ids[index] && row.sortOrder === index
      );
      if (alreadyOrdered) {
        return Result.ok();
      }

      await MenuCategoryRepository.reorder(configId, input.ids, tx);
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok();
    });
  }

  private static normalizeName(value: string): string {
    return value.trim().toLowerCase();
  }

  private static buildCategoryPatch(
    current: MenuCategory,
    input: UpdateMenuCategoryInput
  ): UpdateMenuCategoryPatch {
    const patch: UpdateMenuCategoryPatch = {};
    if (input.nameEn !== undefined && input.nameEn !== current.nameEn) {
      patch.nameEn = input.nameEn;
    }
    if (input.nameAr !== undefined && input.nameAr !== current.nameAr) {
      patch.nameAr = input.nameAr;
    }
    return patch;
  }

  private static async stageConflictingNames(
    configId: number,
    existing: readonly MenuCategory[],
    entries: readonly UpdateMenuCategoryEntry[],
    tx: DbExecutor
  ): Promise<void> {
    const currentEn = new Map(
      existing.map((row) => [
        MenuCategoryService.normalizeName(row.nameEn),
        row.id,
      ])
    );
    const currentAr = new Map(
      existing.map((row) => [
        MenuCategoryService.normalizeName(row.nameAr),
        row.id,
      ])
    );

    const needsStaging = entries.some(
      ({ id, patch }) =>
        (patch.nameEn !== undefined &&
          (currentEn.get(MenuCategoryService.normalizeName(patch.nameEn)) ??
            id) !== id) ||
        (patch.nameAr !== undefined &&
          (currentAr.get(MenuCategoryService.normalizeName(patch.nameAr)) ??
            id) !== id)
    );
    if (!needsStaging) return;

    const token = randomUUID();
    await MenuCategoryRepository.updateMany(
      configId,
      entries.map(({ id, patch }) => ({
        id,
        patch: {
          ...(patch.nameEn !== undefined
            ? { nameEn: `__tmp_${token}_${id}` }
            : {}),
          ...(patch.nameAr !== undefined
            ? { nameAr: `__tmp_${token}_${id}` }
            : {}),
        },
      })),
      tx
    );
  }
}
