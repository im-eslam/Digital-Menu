import { Hono } from "hono";
import { MenuAddonController } from "./controllers/addon.controller.ts";
import { MenuCategoryController } from "./controllers/category.controller.ts";
import { MenuConfigController } from "./controllers/config.controller.ts";
import { MenuPairingController } from "./controllers/pairing.controller.ts";
import { MenuPriceController } from "./controllers/price.controller.ts";
import { MenuProductController } from "./controllers/product.controller.ts";
import { MenuReadController } from "./controllers/read.controller.ts";
import { MenuRelatedController } from "./controllers/related.controller.ts";
import { MenuSignatureController } from "./controllers/signature.controller.ts";

/**
 * @module MenuController
 * @returns {Response} 404 - { errorCode: "GLOBAL_NOT_FOUND" }
 * @returns {Response} 413 - { errorCode: "GLOBAL_PAYLOAD_TOO_LARGE" }
 * @returns {Response} 500 - { errorCode: "GLOBAL_SERVER_ERROR" }
 */
export class MenuController {
  static routes(): Hono {
    const router = new Hono();
    router.route("/", MenuReadController.routes());
    router.route("/", MenuConfigController.routes());
    router.route("/", MenuCategoryController.routes());
    router.route("/", MenuProductController.routes());
    router.route("/", MenuPriceController.routes());
    router.route("/", MenuAddonController.routes());
    router.route("/", MenuRelatedController.routes());
    router.route("/", MenuSignatureController.routes());
    router.route("/", MenuPairingController.routes());
    return router;
  }
}
