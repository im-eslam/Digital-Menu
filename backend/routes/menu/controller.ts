import { Hono } from "hono";
import {
  MenuConfigController,
  MenuReadController,
} from "./controllers/_index.ts";

export class MenuController {
  static routes(): Hono {
    const router = new Hono();

    router.route("/", MenuReadController.routes());
    router.route("/", MenuConfigController.routes());

    return router;
  }
}
