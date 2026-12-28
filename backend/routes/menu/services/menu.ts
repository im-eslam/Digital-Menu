import { Result } from "../../../common/returns.ts";
import { MenuAddonRepository } from "../../../repositories/addons.ts";
import { MenuCategoryRepository } from "../../../repositories/categories.ts";
import { ClientRepository } from "../../../repositories/clients.ts";
import { MenuConfigRepository } from "../../../repositories/config.ts";
import { MenuPairingItemRepository } from "../../../repositories/pairing-items.ts";
import { MenuPairingRepository } from "../../../repositories/pairings.ts";
import { MenuPopupRepository } from "../../../repositories/popups.ts";
import { MenuProductAddonRepository } from "../../../repositories/product-addons.ts";
import { MenuProductPriceRepository } from "../../../repositories/product-prices.ts";
import { MenuProductRelatedRepository } from "../../../repositories/product-related.ts";
import { MenuProductRepository } from "../../../repositories/products.ts";
import { MenuSignatureRepository } from "../../../repositories/signatures.ts";
import { toMenu, type MenuDto } from "../dtos/read/menu.ts";
import { MenuErrors } from "../errors/menu.ts";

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

    const clientId = client.id;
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
