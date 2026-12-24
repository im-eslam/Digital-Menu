import { Hono } from "hono";
import { MenuReadController } from "./controllers/_index.ts";

export class MenuController {
  static routes(): Hono {
    const router = new Hono();

    router.route("/", MenuReadController.routes());

    return router;
  }
}
