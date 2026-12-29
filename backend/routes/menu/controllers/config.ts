import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { handleResult } from "../../../common/http.ts";
import { Result } from "../../../common/returns.ts";
import type { MenuConfig } from "../../../models/menu-config.ts";
import { USER_PERMISSIONS } from "../../../models/users.ts";
import { AuthController, type AuthContextEnv } from "../../auth/controller.ts";
import { toMenuConfig } from "../dtos/read/config.ts";
import { MenuConfigService } from "../services/config.ts";

export type MenuConfigContextEnv = {
  Variables: AuthContextEnv["Variables"] & { menuConfig: MenuConfig };
};

type AdminMenuConfigContext = Context<MenuConfigContextEnv>;

export class MenuConfigController {
  static routes(): Hono<MenuConfigContextEnv> {
    const router = new Hono<MenuConfigContextEnv>();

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
      MenuConfigController.requireMenuConfig,
      MenuConfigController.get
    );

    return router;
  }

  /**
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static readonly requireMenuConfig = createMiddleware<MenuConfigContextEnv>(
    async (c, next) => {
      const result = await MenuConfigService.getByClient(c.get("clientId"));
      if (!result.isSuccess) {
        return handleResult(c, result);
      }

      c.set("menuConfig", result.value);
      await next();
    }
  );

  static get(c: AdminMenuConfigContext): Response {
    return handleResult(c, Result.ok(toMenuConfig(c.get("menuConfig"))));
  }
}
