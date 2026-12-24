import { Result } from "../../../common/returns.ts";
import { ClientRepository } from "../../../repositories/clients.ts";
import {
  MenuAddonRepository,
  MenuCategoryRepository,
  MenuConfigRepository,
  MenuPairingItemRepository,
  MenuPairingRepository,
  MenuPopupRepository,
  MenuProductAddonRepository,
  MenuProductPriceRepository,
  MenuProductRelatedRepository,
  MenuProductRepository,
  MenuSignatureRepository,
} from "../../../repositories/menu/_index.ts";
import { toMenu, type MenuDto } from "../dtos/read/menu.ts";
import { MenuErrors } from "../errors.ts";

export class MenuService {
  static async getByClientPath(clientPath: string): Promise<Result<MenuDto>> {
    const client = await ClientRepository.getByPath(clientPath);
    if (!client) {
      return Result.fail(
        MenuErrors.ClientNotFound,
        `clientPath=${clientPath} not found`
      );
    }
    if (!client.isActive) {
      return Result.fail(
        MenuErrors.ClientInactive,
        `client ${client.id} inactive`
      );
    }

    return MenuService.getByClientId(client.id);
  }

  static async getByClientId(clientId: string): Promise<Result<MenuDto>> {
    const [
      config,
      popup,
      addons,
      categories,
      products,
      prices,
      productAddons,
      productRelated,
      signatures,
      pairings,
      pairingItems,
    ] = await Promise.all([
      MenuConfigRepository.getById(clientId),
      MenuPopupRepository.getByConfig(clientId),
      MenuAddonRepository.listByConfig(clientId),
      MenuCategoryRepository.listByConfig(clientId),
      MenuProductRepository.listByConfig(clientId),
      MenuProductPriceRepository.listByConfig(clientId),
      MenuProductAddonRepository.listByConfig(clientId),
      MenuProductRelatedRepository.listByConfig(clientId),
      MenuSignatureRepository.listByConfig(clientId),
      MenuPairingRepository.listByConfig(clientId),
      MenuPairingItemRepository.listByConfig(clientId),
    ]);

    if (!config) {
      return Result.fail(
        MenuErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    return Result.ok(
      toMenu({
        config,
        popup,
        addons,
        categories,
        products,
        prices,
        productAddons,
        productRelated,
        signatures,
        pairings,
        pairingItems,
      })
    );
  }
}
