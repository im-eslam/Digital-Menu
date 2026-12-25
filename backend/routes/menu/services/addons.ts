import { randomUUID } from "node:crypto";
import { Result } from "../../../common/returns.ts";
import { db } from "../../../lib/db.ts";
import type { MenuAddon } from "../../../models/menu/addons.ts";
import {
  MenuAddonRepository,
  type UpdateMenuAddonEntry,
  type UpdateMenuAddonPatch,
} from "../../../repositories/menu/addons.ts";
import { MenuConfigRepository } from "../../../repositories/menu/config.ts";
import { toMenuAddon, type MenuAddonDto } from "../dtos/read/addons.ts";
import type { DeletedCountDto } from "../dtos/read/_helpers.ts";
import type {
  CreateManyMenuAddonsInput,
  CreateMenuAddonInput,
  UpdateManyMenuAddonsInput,
  UpdateMenuAddonInput,
} from "../dtos/write/addons.ts";
import type { DeleteIdsInput } from "../dtos/write/_helpers.ts";
import { MenuAddonErrors } from "../errors/addons.ts";

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

function findStagedIds(
  existing: readonly MenuAddon[],
  entries: readonly UpdateMenuAddonEntry[],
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
  existing: readonly MenuAddon[],
  entries: readonly UpdateMenuAddonEntry[]
): UpdateMenuAddonEntry[] {
  const stagedEn = findStagedIds(existing, entries, "nameEn");
  const stagedAr = findStagedIds(existing, entries, "nameAr");
  if (stagedEn.size === 0 && stagedAr.size === 0) {
    return [];
  }

  const token = randomUUID();
  const stagedIds = new Set([...stagedEn, ...stagedAr]);
  const stagingEntries: UpdateMenuAddonEntry[] = [];

  for (const id of stagedIds) {
    const tempName = `__tmp_${token}_${id}`;
    const patch: UpdateMenuAddonPatch = {};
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

export class MenuAddonService {
  static async list(clientId: string): Promise<Result<MenuAddonDto[]>> {
    const [hasConfig, rows] = await Promise.all([
      MenuConfigRepository.exists(clientId),
      MenuAddonRepository.listByConfig(clientId),
    ]);
    if (!hasConfig) {
      return Result.fail(
        MenuAddonErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    return Result.ok(rows.map(toMenuAddon));
  }

  static async getById(
    clientId: string,
    id: number
  ): Promise<Result<MenuAddonDto>> {
    const row = await MenuAddonRepository.getById(clientId, id);
    if (!row) {
      return Result.fail(
        MenuAddonErrors.AddonNotFound,
        `addon ${id} not found for clientId=${clientId}`
      );
    }

    return Result.ok(toMenuAddon(row));
  }

  static async create(
    clientId: string,
    input: CreateMenuAddonInput
  ): Promise<Result<MenuAddonDto>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuAddonErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const nameTaken = await MenuAddonRepository.isNameTaken(
        clientId,
        { nameEn: input.nameEn, nameAr: input.nameAr },
        tx
      );
      if (nameTaken) {
        return Result.fail(
          MenuAddonErrors.AddonNameTaken,
          `addon name already taken for clientId=${clientId}`
        );
      }

      const created = await MenuAddonRepository.insert(
        {
          configId: clientId,
          nameEn: input.nameEn,
          nameAr: input.nameAr,
          price: input.price,
          isAvailable: input.isAvailable,
        },
        tx
      );
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok(toMenuAddon(created));
    });
  }

  static async createMany(
    clientId: string,
    input: CreateManyMenuAddonsInput
  ): Promise<Result<MenuAddonDto[]>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuAddonErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const existing = await MenuAddonRepository.listByConfig(clientId, tx);
      const takenEn = new Set(existing.map((row) => normalizeName(row.nameEn)));
      const takenAr = new Set(existing.map((row) => normalizeName(row.nameAr)));

      for (const item of input.items) {
        const keyEn = normalizeName(item.nameEn);
        const keyAr = normalizeName(item.nameAr);
        if (takenEn.has(keyEn) || takenAr.has(keyAr)) {
          return Result.fail(
            MenuAddonErrors.AddonNameTaken,
            `addon name already taken for clientId=${clientId}`
          );
        }
        takenEn.add(keyEn);
        takenAr.add(keyAr);
      }

      const created = await MenuAddonRepository.insertMany(
        input.items.map((item) => ({
          configId: clientId,
          nameEn: item.nameEn,
          nameAr: item.nameAr,
          price: item.price,
          isAvailable: item.isAvailable,
        })),
        tx
      );
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok(created.map(toMenuAddon));
    });
  }

  static async update(
    clientId: string,
    id: number,
    input: UpdateMenuAddonInput
  ): Promise<Result<MenuAddonDto>> {
    return db.transaction(async (tx) => {
      const current = await MenuAddonRepository.getById(clientId, id, tx);
      if (!current) {
        return Result.fail(
          MenuAddonErrors.AddonNotFound,
          `addon ${id} not found for clientId=${clientId}`
        );
      }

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
      if (Object.keys(patch).length === 0) {
        return Result.ok(toMenuAddon(current));
      }

      if (patch.nameEn !== undefined || patch.nameAr !== undefined) {
        const nameTaken = await MenuAddonRepository.isNameTaken(
          clientId,
          { nameEn: patch.nameEn, nameAr: patch.nameAr, excludeId: current.id },
          tx
        );
        if (nameTaken) {
          return Result.fail(
            MenuAddonErrors.AddonNameTaken,
            `addon name already taken for clientId=${clientId}`
          );
        }
      }

      const updated = await MenuAddonRepository.update(clientId, id, patch, tx);
      if (!updated) {
        return Result.fail(
          MenuAddonErrors.AddonNotFound,
          `addon ${id} vanished before update for clientId=${clientId}`
        );
      }
      await MenuConfigRepository.touch(clientId, tx);

      return Result.ok(toMenuAddon(updated));
    });
  }

  static async updateMany(
    clientId: string,
    input: UpdateManyMenuAddonsInput
  ): Promise<Result<MenuAddonDto[]>> {
    return db.transaction(async (tx) => {
      const existing = await MenuAddonRepository.listByConfig(clientId, tx);
      const existingById = new Map(existing.map((row) => [row.id, row]));

      const itemById = new Map(input.items.map((item) => [item.id, item]));
      for (const item of input.items) {
        if (!existingById.has(item.id)) {
          return Result.fail(
            MenuAddonErrors.AddonNotFound,
            `addon ${item.id} not found for clientId=${clientId}`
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
            MenuAddonErrors.AddonNameTaken,
            `addon name already taken for clientId=${clientId}`
          );
        }
        takenEn.add(keyEn);
        takenAr.add(keyAr);
      }

      const entries: UpdateMenuAddonEntry[] = [];
      for (const item of input.items) {
        const current = existingById.get(item.id)!;
        const patch: UpdateMenuAddonPatch = {};
        if (item.nameEn !== undefined && item.nameEn !== current.nameEn) {
          patch.nameEn = item.nameEn;
        }
        if (item.nameAr !== undefined && item.nameAr !== current.nameAr) {
          patch.nameAr = item.nameAr;
        }
        if (item.price !== undefined && item.price !== current.price) {
          patch.price = item.price;
        }
        if (
          item.isAvailable !== undefined &&
          item.isAvailable !== current.isAvailable
        ) {
          patch.isAvailable = item.isAvailable;
        }
        if (Object.keys(patch).length > 0) {
          entries.push({ id: item.id, patch });
        }
      }

      if (entries.length === 0) {
        return Result.ok(
          input.items.map((item) => toMenuAddon(existingById.get(item.id)!))
        );
      }

      const stagingEntries = buildStagingEntries(existing, entries);
      if (stagingEntries.length > 0) {
        await MenuAddonRepository.updateMany(clientId, stagingEntries, tx);
      }

      const updatedRows = await MenuAddonRepository.updateMany(
        clientId,
        entries,
        tx
      );
      await MenuConfigRepository.touch(clientId, tx);

      const updatedById = new Map(updatedRows.map((row) => [row.id, row]));
      return Result.ok(
        input.items.map((item) =>
          toMenuAddon(updatedById.get(item.id) ?? existingById.get(item.id)!)
        )
      );
    });
  }

  static async delete(clientId: string, id: number): Promise<Result<void>> {
    return db.transaction(async (tx) => {
      const deleted = await MenuAddonRepository.delete(clientId, id, tx);
      if (!deleted) {
        return Result.fail(
          MenuAddonErrors.AddonNotFound,
          `addon ${id} not found for clientId=${clientId}`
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
          MenuAddonErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const deleted = await MenuAddonRepository.deleteMany(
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
}
