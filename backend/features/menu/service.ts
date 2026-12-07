import { MenuAddonService } from "./services/addon.service.ts";
import { MenuCategoryService } from "./services/category.service.ts";
import { MenuConfigService } from "./services/config.service.ts";
import { MenuPairingService } from "./services/pairing.service.ts";
import { MenuPriceService } from "./services/price.service.ts";
import { MenuProductService } from "./services/product.service.ts";
import { MenuReadService } from "./services/read.service.ts";
import { MenuRelatedService } from "./services/related.service.ts";
import { MenuSignatureService } from "./services/signature.service.ts";

export class MenuService {
  static readonly read = MenuReadService;
  static readonly config = MenuConfigService;
  static readonly categories = MenuCategoryService;
  static readonly products = MenuProductService;
  static readonly prices = MenuPriceService;
  static readonly addons = MenuAddonService;
  static readonly related = MenuRelatedService;
  static readonly signatures = MenuSignatureService;
  static readonly pairings = MenuPairingService;

  static readonly getMenu = MenuReadService.getMenu;
}

export {
  MenuAddonService,
  MenuCategoryService,
  MenuConfigService,
  MenuPairingService,
  MenuPriceService,
  MenuProductService,
  MenuReadService,
  MenuRelatedService,
  MenuSignatureService,
};
