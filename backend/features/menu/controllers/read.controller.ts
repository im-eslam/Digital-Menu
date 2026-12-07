import { Hono } from "hono";
import { handleResult } from "../../../common/controller.ts";
import { MenuService } from "../service.ts";
import type { ClientContext } from "./helpers.ts";

export class MenuReadController {
  static routes(): Hono {
    const router = new Hono();
    router.get("/:clientId/menu", MenuReadController.getMenu);
    return router;
  }

  /**
   * @name GET /api/:clientId/menu
   * @returns {Response} 200 - MenuDto
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
   */
  static async getMenu(c: ClientContext): Promise<Response> {
    const result = await MenuService.read.getMenu(c.req.param("clientId"));
    return handleResult(c, result);
  }
}
