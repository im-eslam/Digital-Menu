import { Result } from "../../../common/returns.ts";
import type { MenuConfig } from "../../../models/menu-config.ts";
import { MenuConfigRepository } from "../../../repositories/menu-config.ts";
import { MenuConfigErrors } from "../errors/config.ts";

export class MenuConfigService {
  static async getByClient(clientId: string): Promise<Result<MenuConfig>> {
    const config = await MenuConfigRepository.getByClient(clientId);
    if (!config) {
      return Result.fail(
        MenuConfigErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    return Result.ok(config);
  }
}
