import { randomUUID } from "node:crypto";
import { Result } from "../../../common/returns.ts";
import { db, type DbExecutor } from "../../../lib/db.ts";
import type { MenuAddon } from "../../../models/menu-addons.ts";
import {
  MenuAddonRepository,
  type UpdateMenuAddonEntry,
  type UpdateMenuAddonPatch,
} from "../../../repositories/menu-addons.ts";
import { MenuConfigRepository } from "../../../repositories/menu-config.ts";
import { toMenuAddon, type MenuAddonDto } from "../dtos/read/addons.ts";
import type {
  CreateManyMenuAddonsInput,
  CreateMenuAddonInput,
  UpdateManyMenuAddonsInput,
  UpdateMenuAddonInput,
} from "../dtos/write/addons.ts";
import { MenuAddonErrors } from "../errors/addons.ts";

export class MenuAddonService {
  static async list(configId: number): Promise<Result<MenuAddonDto[]>> {
    const rows = await MenuAddonRepository.list(configId);
    return Result.ok(rows.map(toMenuAddon));
  }

  static async getById(
    configId: number,
    id: number
  ): Promise<Result<MenuAddonDto>> {
    const row = await MenuAddonRepository.getById(configId, id);
    if (!row) {
      return Result.fail(
        MenuAddonErrors.AddonNotFound,
        `addon ${id} not found for configId=${configId}`
      );
    }

    return Result.ok(toMenuAddon(row));
  }

  static async create(
    configId: number,
    input: CreateMenuAddonInput
  ): Promise<Result<MenuAddonDto>> {
    return db.transaction(async (tx) => {
      const nameTaken = await MenuAddonRepository.isNameTaken(
        configId,
        { nameEn: input.nameEn, nameAr: input.nameAr },
        tx
      );
      if (nameTaken) {
        return Result.fail(
          MenuAddonErrors.AddonNameTaken,
          `addon name already taken for configId=${configId}`
        );
      }

      const created = await MenuAddonRepository.insert(
        {
          configId,
          nameEn: input.nameEn,
          nameAr: input.nameAr,
          price: input.price,
          isAvailable: input.isAvailable,
        },
        tx
      );
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok(toMenuAddon(created));
    });
  }

  static async createMany(
    configId: number,
    input: CreateManyMenuAddonsInput
  ): Promise<Result<MenuAddonDto[]>> {
    return db.transaction(async (tx) => {
      const existing = await MenuAddonRepository.list(configId, tx);
      const takenEn = new Set(
        existing.map((row) => MenuAddonService.normalizeName(row.nameEn))
      );
      const takenAr = new Set(
        existing.map((row) => MenuAddonService.normalizeName(row.nameAr))
      );

      for (const item of input.items) {
        const keyEn = MenuAddonService.normalizeName(item.nameEn);
        const keyAr = MenuAddonService.normalizeName(item.nameAr);
        if (takenEn.has(keyEn) || takenAr.has(keyAr)) {
          return Result.fail(
            MenuAddonErrors.AddonNameTaken,
            `addon name already taken for configId=${configId}`
          );
        }
        takenEn.add(keyEn);
        takenAr.add(keyAr);
      }

      const created = await MenuAddonRepository.insertMany(
        input.items.map((item) => ({
          configId,
          nameEn: item.nameEn,
          nameAr: item.nameAr,
          price: item.price,
          isAvailable: item.isAvailable,
        })),
        tx
      );
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok(created.map(toMenuAddon));
    });
  }

  static async update(
    configId: number,
    id: number,
    input: UpdateMenuAddonInput
  ): Promise<Result<MenuAddonDto>> {
    return db.transaction(async (tx) => {
      const current = await MenuAddonRepository.getById(configId, id, tx);
      if (!current) {
        return Result.fail(
          MenuAddonErrors.AddonNotFound,
          `addon ${id} not found for configId=${configId}`
        );
      }

      const patch = MenuAddonService.buildAddonPatch(current, input);
      if (Object.keys(patch).length === 0) {
        return Result.ok(toMenuAddon(current));
      }

      if (patch.nameEn !== undefined || patch.nameAr !== undefined) {
        const nameTaken = await MenuAddonRepository.isNameTaken(
          configId,
          { nameEn: patch.nameEn, nameAr: patch.nameAr, excludeId: current.id },
          tx
        );
        if (nameTaken) {
          return Result.fail(
            MenuAddonErrors.AddonNameTaken,
            `addon name already taken for configId=${configId}`
          );
        }
      }

      const updated = await MenuAddonRepository.update(configId, id, patch, tx);
      if (!updated) {
        return Result.fail(
          MenuAddonErrors.AddonNotFound,
          `addon ${id} vanished before update for configId=${configId}`
        );
      }
      await MenuConfigRepository.touch(configId, tx);

      return Result.ok(toMenuAddon(updated));
    });
  }

  static async updateMany(
    configId: number,
    input: UpdateManyMenuAddonsInput
  ): Promise<Result<MenuAddonDto[]>> {
    return db.transaction(async (tx) => {
      const existing = await MenuAddonRepository.list(configId, tx);
      const existingById = new Map(existing.map((row) => [row.id, row]));

      const itemById = new Map(input.items.map((item) => [item.id, item]));
      for (const item of input.items) {
        if (!existingById.has(item.id)) {
          return Result.fail(
            MenuAddonErrors.AddonNotFound,
            `addon ${item.id} not found for configId=${configId}`
          );
        }
      }

      const takenEn = new Set<string>();
      const takenAr = new Set<string>();
      for (const row of existing) {
        const next = itemById.get(row.id);
        const keyEn = MenuAddonService.normalizeName(
          next?.nameEn ?? row.nameEn
        );
        const keyAr = MenuAddonService.normalizeName(
          next?.nameAr ?? row.nameAr
        );
        if (takenEn.has(keyEn) || takenAr.has(keyAr)) {
          return Result.fail(
            MenuAddonErrors.AddonNameTaken,
            `addon name already taken for configId=${configId}`
          );
        }
        takenEn.add(keyEn);
        takenAr.add(keyAr);
      }

      const entries: UpdateMenuAddonEntry[] = [];
      for (const item of input.items) {
        const patch = MenuAddonService.buildAddonPatch(
          existingById.get(item.id)!,
          item
        );
        if (Object.keys(patch).length > 0) {
          entries.push({ id: item.id, patch });
        }
      }

      if (entries.length === 0) {
        return Result.ok(
          input.items.map((item) => toMenuAddon(existingById.get(item.id)!))
        );
      }

      await MenuAddonService.stageConflictingNames(
        configId,
        existing,
        entries,
        tx
      );
      const updatedRows = await MenuAddonRepository.updateMany(
        configId,
        entries,
        tx
      );
      await MenuConfigRepository.touch(configId, tx);

      const updatedById = new Map(updatedRows.map((row) => [row.id, row]));
      return Result.ok(
        input.items.map((item) =>
          toMenuAddon(updatedById.get(item.id) ?? existingById.get(item.id)!)
        )
      );
    });
  }

  static async delete(configId: number, id: number): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const deleted = await MenuAddonRepository.delete(configId, id, tx);
      if (!deleted) {
        return Result.fail(
          MenuAddonErrors.AddonNotFound,
          `addon ${id} not found for configId=${configId}`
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
      const deleted = await MenuAddonRepository.deleteMany(configId, ids, tx);
      if (deleted > 0) {
        await MenuConfigRepository.touch(configId, tx);
      }

      return Result.ok({ deleted });
    });
  }

  private static normalizeName(value: string): string {
    return value.trim().toLowerCase();
  }

  private static buildAddonPatch(
    current: MenuAddon,
    input: UpdateMenuAddonInput
  ): UpdateMenuAddonPatch {
    const patch: UpdateMenuAddonPatch = {};
    if (input.nameEn !== undefined && input.nameEn !== current.nameEn) {
      patch.nameEn = input.nameEn;
    }
    if (input.nameAr !== undefined && input.nameAr !== current.nameAr) {
      patch.nameAr = input.nameAr;
    }
    if (input.price !== undefined && input.price !== current.price) {
      patch.price = input.price;
    }
    if (
      input.isAvailable !== undefined &&
      input.isAvailable !== current.isAvailable
    ) {
      patch.isAvailable = input.isAvailable;
    }
    return patch;
  }

  private static async stageConflictingNames(
    configId: number,
    existing: readonly MenuAddon[],
    entries: readonly UpdateMenuAddonEntry[],
    tx: DbExecutor
  ): Promise<void> {
    const currentEn = new Map(
      existing.map((row) => [
        MenuAddonService.normalizeName(row.nameEn),
        row.id,
      ])
    );
    const currentAr = new Map(
      existing.map((row) => [
        MenuAddonService.normalizeName(row.nameAr),
        row.id,
      ])
    );

    const needsStaging = entries.some(
      ({ id, patch }) =>
        (patch.nameEn !== undefined &&
          (currentEn.get(MenuAddonService.normalizeName(patch.nameEn)) ??
            id) !== id) ||
        (patch.nameAr !== undefined &&
          (currentAr.get(MenuAddonService.normalizeName(patch.nameAr)) ??
            id) !== id)
    );
    if (!needsStaging) return;

    const token = randomUUID();
    const staged = entries
      .filter(
        ({ patch }) => patch.nameEn !== undefined || patch.nameAr !== undefined
      )
      .map(({ id, patch }) => ({
        id,
        patch: {
          ...(patch.nameEn !== undefined
            ? { nameEn: `__tmp_${token}_${id}` }
            : {}),
          ...(patch.nameAr !== undefined
            ? { nameAr: `__tmp_${token}_${id}` }
            : {}),
        },
      }));
    await MenuAddonRepository.updateMany(configId, staged, tx);
  }
}
