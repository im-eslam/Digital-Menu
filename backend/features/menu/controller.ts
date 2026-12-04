import { Hono, type Context } from "hono";
import { handleResult } from "../../common/controller.ts";
import { MenuService } from "./service.ts";

/**
 * @module MenuController
 * @returns {Response} 404 - { errorCode: "NOT_FOUND" }
 * @returns {Response} 500 - { errorCode: "SERVER_ERROR" }
 */
export class MenuController {
  static routes(): Hono {
    const router = new Hono();
    router.get("/:clientSlug/menu", MenuController.getMenu);
    return router;
  }

  /**
   * @name GET /api/:clientSlug/menu
   * @returns {Response} 200 - MenuDto
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
   */
  static async getMenu(c: Context): Promise<Response> {
    const clientSlug = c.req.param("clientSlug") ?? "";
    const result = await MenuService.getMenu(clientSlug);
    return handleResult(c, result);
  }
}
