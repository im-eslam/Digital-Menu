import { Hono, type Context, type Env } from "hono";
import { handleResult } from "../../common/controller.ts";
import { fail } from "../../common/results.ts";
import { CLIENT_LIMITS } from "../../schema/_index.ts";
import { MenuErrors } from "./errors.ts";
import { MenuService } from "./service.ts";

type MenuContext = Context<Env, "/:clientId/menu">;

function isValidClientId(value: string): boolean {
  return (
    value.length >= CLIENT_LIMITS.id.min &&
    value.length <= CLIENT_LIMITS.id.max &&
    CLIENT_LIMITS.id.pattern.test(value)
  );
}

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
  static async getMenu(c: MenuContext): Promise<Response> {
    const clientId = c.req.param("clientId");
    if (!isValidClientId(clientId)) {
      return handleResult(
        c,
        fail(MenuErrors.ClientNotFound, `malformed client id`)
      );
    }

    return handleResult(c, await MenuService.getMenu(clientId));
  }
}
