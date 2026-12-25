import { randomUUID } from "node:crypto";
import { Result } from "../../../common/returns.ts";
import { db } from "../../../lib/db.ts";
import type { MenuCategory } from "../../../models/menu/categories.ts";
import {
  MenuCategoryRepository,
  type UpdateMenuCategoryEntry,
  type UpdateMenuCategoryPatch,
} from "../../../repositories/menu/categories.ts";
import { MenuConfigRepository } from "../../../repositories/menu/config.ts";
import {
  toMenuCategory,
  type MenuCategoryDto,
} from "../dtos/read/categories.ts";
import type { DeletedCountDto } from "../dtos/read/_helpers.ts";
import type {
  CreateManyMenuCategoriesInput,
  CreateMenuCategoryInput,
  ReorderMenuCategoriesInput,
  UpdateManyMenuCategoriesInput,
  UpdateMenuCategoryInput,
} from "../dtos/write/categories.ts";
import type { DeleteIdsInput } from "../dtos/write/_helpers.ts";
import { MenuCategoryErrors } from "../errors/categories.ts";

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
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

function findStagedIds(
  existing: readonly MenuCategory[],
  entries: readonly UpdateMenuCategoryEntry[],
  field: "nameEn" | "nameAr"
): Set<number> {
  const occupied = new Map<string, number>();
  const initialKeyById = new Map<number, string>();
  for (const row of existing) {
    const key = normalizeName(row[field]);
    occupied.set(key, row.id);
    initialKeyById.set(row.id, key);
  }

  const staged = new Set<number>();
  for (const entry of entries) {
    const nextValue = entry.patch[field];
    if (nextValue === undefined) {
      continue;
    }

    const targetKey = normalizeName(nextValue);
    const ownerId = occupied.get(targetKey);
    if (ownerId !== undefined && ownerId !== entry.id) {
      staged.add(ownerId);
      occupied.delete(targetKey);
    }

    if (!staged.has(entry.id)) {
      const currentKey = initialKeyById.get(entry.id);
      if (currentKey !== undefined && occupied.get(currentKey) === entry.id) {
        occupied.delete(currentKey);
      }
    }
    occupied.set(targetKey, entry.id);
  }

  return staged;
}

function buildStagingEntries(
  existing: readonly MenuCategory[],
  entries: readonly UpdateMenuCategoryEntry[]
): UpdateMenuCategoryEntry[] {
  const stagedEn = findStagedIds(existing, entries, "nameEn");
  const stagedAr = findStagedIds(existing, entries, "nameAr");
  if (stagedEn.size === 0 && stagedAr.size === 0) {
    return [];
  }

  const token = randomUUID();
  const stagedIds = new Set([...stagedEn, ...stagedAr]);
  const stagingEntries: UpdateMenuCategoryEntry[] = [];

  for (const id of stagedIds) {
    const tempName = `__tmp_${token}_${id}`;
    const patch: UpdateMenuCategoryPatch = {};
    if (stagedEn.has(id)) {
      patch.nameEn = tempName;
    }
    if (stagedAr.has(id)) {
      patch.nameAr = tempName;
    }
    stagingEntries.push({ id, patch });
  }

  return stagingEntries;
}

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

  static async createMany(
    clientId: string,
    input: CreateManyMenuCategoriesInput
  ): Promise<Result<MenuCategoryDto[]>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuCategoryErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const existing = await MenuCategoryRepository.listByConfig(clientId, tx);
      const takenEn = new Set(existing.map((row) => normalizeName(row.nameEn)));
      const takenAr = new Set(existing.map((row) => normalizeName(row.nameAr)));

      for (const item of input.items) {
        const keyEn = normalizeName(item.nameEn);
        const keyAr = normalizeName(item.nameAr);
        if (takenEn.has(keyEn) || takenAr.has(keyAr)) {
          return Result.fail(
            MenuCategoryErrors.CategoryNameTaken,
            `category name already taken for clientId=${clientId}`
          );
        }
        takenEn.add(keyEn);
        takenAr.add(keyAr);
      }

      const baseSortOrder = await MenuCategoryRepository.nextSortOrder(
        clientId,
        tx
      );
      const created = await MenuCategoryRepository.insertMany(
        input.items.map((item, index) => ({
          configId: clientId,
          nameEn: item.nameEn,
          nameAr: item.nameAr,
          sortOrder: baseSortOrder + index,
        })),
        tx
      );
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok(created.map(toMenuCategory));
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

  static async updateMany(
    clientId: string,
    input: UpdateManyMenuCategoriesInput
  ): Promise<Result<MenuCategoryDto[]>> {
    return db.transaction(async (tx) => {
      const existing = await MenuCategoryRepository.listByConfig(clientId, tx);
      const existingById = new Map(existing.map((row) => [row.id, row]));

      const itemById = new Map(input.items.map((item) => [item.id, item]));
      for (const item of input.items) {
        if (!existingById.has(item.id)) {
          return Result.fail(
            MenuCategoryErrors.CategoryNotFound,
            `category ${item.id} not found for clientId=${clientId}`
          );
        }
      }

      const takenEn = new Set<string>();
      const takenAr = new Set<string>();
      for (const row of existing) {
        const next = itemById.get(row.id);
        const keyEn = normalizeName(next?.nameEn ?? row.nameEn);
        const keyAr = normalizeName(next?.nameAr ?? row.nameAr);
        if (takenEn.has(keyEn) || takenAr.has(keyAr)) {
          return Result.fail(
            MenuCategoryErrors.CategoryNameTaken,
            `category name already taken for clientId=${clientId}`
          );
        }
        takenEn.add(keyEn);
        takenAr.add(keyAr);
      }

      const entries: UpdateMenuCategoryEntry[] = [];
      for (const item of input.items) {
        const current = existingById.get(item.id)!;
        const patch: UpdateMenuCategoryPatch = {};
        if (item.nameEn !== undefined && item.nameEn !== current.nameEn) {
          patch.nameEn = item.nameEn;
        }
        if (item.nameAr !== undefined && item.nameAr !== current.nameAr) {
          patch.nameAr = item.nameAr;
        }
        if (Object.keys(patch).length > 0) {
          entries.push({ id: item.id, patch });
        }
      }

      if (entries.length === 0) {
        return Result.ok(
          input.items.map((item) => toMenuCategory(existingById.get(item.id)!))
        );
      }

      const stagingEntries = buildStagingEntries(existing, entries);
      if (stagingEntries.length > 0) {
        await MenuCategoryRepository.updateMany(clientId, stagingEntries, tx);
      }

      const updatedRows = await MenuCategoryRepository.updateMany(
        clientId,
        entries,
        tx
      );
      await MenuConfigRepository.touch(clientId, tx);

      const updatedById = new Map(updatedRows.map((row) => [row.id, row]));
      return Result.ok(
        input.items.map((item) =>
          toMenuCategory(updatedById.get(item.id) ?? existingById.get(item.id)!)
        )
      );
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

  static async deleteMany(
    clientId: string,
    input: DeleteIdsInput
  ): Promise<Result<DeletedCountDto>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuCategoryErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const deleted = await MenuCategoryRepository.deleteMany(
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
