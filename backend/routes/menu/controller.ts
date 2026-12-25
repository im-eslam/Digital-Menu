import { Hono } from "hono";
import {
  MenuAddonController,
  MenuCategoryController,
  MenuConfigController,
  MenuProductController,
  MenuReadController,
} from "./controllers/_index.ts";

export class MenuController {
  static routes(): Hono {
    const router = new Hono();

    router.route("/", MenuReadController.routes());
    router.route("/", MenuConfigController.routes());
    router.route("/", MenuCategoryController.routes());
    router.route("/", MenuAddonController.routes());
    router.route("/", MenuProductController.routes());

    return router;
  }
}
