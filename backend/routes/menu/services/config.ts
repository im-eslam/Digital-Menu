import { Result } from "../../../common/returns.ts";
import { MenuConfigRepository } from "../../../repositories/menu-config.ts";
import { toMenuConfig, type MenuConfigDto } from "../dtos/read/config.ts";
import { MenuConfigErrors } from "../errors/config.ts";

export class MenuConfigService {
  static async get(clientId: string): Promise<Result<MenuConfigDto>> {
    const config = await MenuConfigRepository.getByClient(clientId);
    if (!config) {
      return Result.fail(
        MenuConfigErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    return Result.ok(toMenuConfig(config));
  }
}
