import { Result } from "../../../common/returns.ts";
import { MenuConfigRepository } from "../../../repositories/menu/config.ts";
import { toMenuConfig, type MenuConfigDto } from "../dtos/read/config.ts";
import type {
  CreateMenuConfigInput,
  UpdateMenuConfigInput,
} from "../dtos/write/config.ts";
import { MenuConfigErrors } from "../errors/config.ts";

export class MenuConfigService {
  static async get(clientId: string): Promise<Result<MenuConfigDto>> {
    const config = await MenuConfigRepository.getById(clientId);
    if (!config) {
      return Result.fail(
        MenuConfigErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    return Result.ok(toMenuConfig(config));
  }

  static async create(
    clientId: string,
    input: CreateMenuConfigInput
  ): Promise<Result<MenuConfigDto>> {
    const exists = await MenuConfigRepository.exists(clientId);
    if (exists) {
      return Result.fail(
        MenuConfigErrors.MenuAlreadyExists,
        `menu config already exists for clientId=${clientId}`
      );
    }

    const created = await MenuConfigRepository.insert({
      clientId,
      currency: input.currency,
    });
    return Result.ok(toMenuConfig(created));
  }

  static async update(
    clientId: string,
    input: UpdateMenuConfigInput
  ): Promise<Result<MenuConfigDto>> {
    const current = await MenuConfigRepository.getById(clientId);
    if (!current) {
      return Result.fail(
        MenuConfigErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }
    if (current.currency === input.currency) {
      return Result.ok(toMenuConfig(current));
    }

    const updated = await MenuConfigRepository.update(clientId, {
      currency: input.currency,
    });
    if (!updated) {
      return Result.fail(
        MenuConfigErrors.MenuNotFound,
        `menu config vanished before update for clientId=${clientId}`
      );
    }

    return Result.ok(toMenuConfig(updated));
  }
}
