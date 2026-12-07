import { Hono, type Context, type Env } from "hono";
import { handleResult } from "../../common/controller.ts";
import { MenuService } from "./service.ts";

type ClientContext = Context<Env, "/:clientId/*">;

/**
 * @module MenuController
 * @returns {Response} 404 - { errorCode: "GLOBAL_NOT_FOUND" }
 * @returns {Response} 500 - { errorCode: "GLOBAL_SERVER_ERROR" }
 */
export class MenuController {
  static routes(): Hono {
    const router = new Hono();
    router.get("/:clientId/menu", MenuController.getMenu);
    return router;
  }

  /**
   * @name GET /api/:clientId/menu
   * @returns {Response} 200 - MenuDto
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
   */
  static async getMenu(c: ClientContext): Promise<Response> {
    const result = await MenuService.getMenu(c.req.param("clientId"));
    return handleResult(c, result);
  }
}
