import { Hono } from "hono";
import {
  MenuAddonController,
  MenuCategoryController,
  MenuConfigController,
  MenuPairingController,
  MenuPopupController,
  MenuProductController,
  MenuReadController,
  MenuSignatureController,
} from "./controllers/_index.ts";

export class MenuController {
  static routes(): Hono {
    const router = new Hono();

    router.route("/", MenuReadController.routes());
    router.route("/", MenuConfigController.routes());
    router.route("/", MenuCategoryController.routes());
    router.route("/", MenuAddonController.routes());
    router.route("/", MenuProductController.routes());
    router.route("/", MenuPopupController.routes());
    router.route("/", MenuSignatureController.routes());
    router.route("/", MenuPairingController.routes());

    return router;
  }
}
