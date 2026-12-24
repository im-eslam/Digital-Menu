import { Hono } from "hono";
import {
  MenuAddonController,
  MenuCategoryController,
  MenuConfigController,
  MenuReadController,
} from "./controllers/_index.ts";

export class MenuController {
  static routes(): Hono {
    const router = new Hono();

    router.route("/", MenuReadController.routes());
    router.route("/", MenuConfigController.routes());
    router.route("/", MenuCategoryController.routes());
    router.route("/", MenuAddonController.routes());

    return router;
  }
}
