import { Result } from "../../../common/returns.ts";
import { ClientRepository } from "../../../repositories/clients.ts";
import { MenuAddonRepository } from "../../../repositories/menu-addons.ts";
import { MenuCategoryRepository } from "../../../repositories/menu-categories.ts";
import { MenuConfigRepository } from "../../../repositories/menu-config.ts";
import { MenuPairingItemRepository } from "../../../repositories/menu-pairing-items.ts";
import { MenuPairingRepository } from "../../../repositories/menu-pairings.ts";
import { MenuPopupRepository } from "../../../repositories/menu-popups.ts";
import { MenuProductAddonRepository } from "../../../repositories/menu-product-addons.ts";
import { MenuProductPriceRepository } from "../../../repositories/menu-product-prices.ts";
import { MenuProductRelatedRepository } from "../../../repositories/menu-product-related.ts";
import { MenuProductRepository } from "../../../repositories/menu-products.ts";
import { MenuSignatureRepository } from "../../../repositories/menu-signatures.ts";
import { toMenu, type MenuDto } from "../dtos/read/menu.ts";
import { MenuErrors } from "../errors/menu.ts";

export class MenuService {
  static async get(clientPath: string): Promise<Result<MenuDto>> {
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

    const config = await MenuConfigRepository.getByClient(client.id);
    if (!config) {
      return Result.fail(
        MenuErrors.MenuNotFound,
        `menu config not found for clientId=${client.id}`
      );
    }

    const configId = config.id;
    const [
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
      MenuPopupRepository.getByConfig(configId),
      MenuAddonRepository.list(configId),
      MenuCategoryRepository.list(configId),
      MenuProductRepository.list(configId),
      MenuProductPriceRepository.list(configId),
      MenuProductAddonRepository.list(configId),
      MenuProductRelatedRepository.list(configId),
      MenuSignatureRepository.list(configId),
      MenuPairingRepository.list(configId),
      MenuPairingItemRepository.list(configId),
    ]);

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
