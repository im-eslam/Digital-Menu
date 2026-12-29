import { Hono, type Context } from "hono";
import { handleResult } from "../../../common/http.ts";
import { USER_PERMISSIONS } from "../../../models/users.ts";
import { AuthController, type AuthContextEnv } from "../../auth/controller.ts";
import { MenuConfigService } from "../services/config.ts";

type AdminMenuConfigContext = Context<AuthContextEnv>;

export class MenuConfigController {
  static routes(): Hono<AuthContextEnv> {
    const router = new Hono<AuthContextEnv>();

    /**
     * @name GET /api/:clientPath/admin/menu/config
     * @returns {Response} 200 - MenuConfigDto
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/config",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.get
    );

    return router;
  }

  static async get(c: AdminMenuConfigContext): Promise<Response> {
    const result = await MenuConfigService.get(c.get("clientId"));
    return handleResult(c, result);
  }
}
