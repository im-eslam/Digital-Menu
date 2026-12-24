import { Hono, type Context } from "hono";
import { handleResult, readJsonBody } from "../../../common/http.ts";
import { parseInput } from "../../../common/validation.ts";
import { USER_PERMISSIONS } from "../../../models/users.ts";
import { AuthController, type AuthContextEnv } from "../../auth/controller.ts";
import {
  createMenuConfigInputSchema,
  updateMenuConfigInputSchema,
} from "../dtos/write/config.ts";
import {
  MENU_CONFIG_FIELD_ERROR_MAP,
  MenuConfigFieldErrors,
} from "../errors/config.ts";
import { MenuConfigService } from "../services/config.ts";

type AdminMenuConfigContext = Context<
  AuthContextEnv,
  "/:clientPath/admin/menu/config"
>;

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

    /**
     * @name POST /api/:clientPath/admin/menu/config
     * @returns {Response} 200 - MenuConfigDto
     * @returns {Response} 400 - { errorCode: "CURRENCY_REQUIRED" | "CURRENCY_TOO_SHORT" | "CURRENCY_TOO_LONG" | "CURRENCY_INVALID" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
     * @returns {Response} 409 - { errorCode: "MENU_ALREADY_EXISTS" }
     */
    router.post(
      "/:clientPath/admin/menu/config",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.create
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/config
     * @returns {Response} 200 - MenuConfigDto
     * @returns {Response} 400 - { errorCode: "CURRENCY_REQUIRED" | "CURRENCY_TOO_SHORT" | "CURRENCY_TOO_LONG" | "CURRENCY_INVALID" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.patch(
      "/:clientPath/admin/menu/config",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.update
    );

    return router;
  }

  static async get(c: AdminMenuConfigContext): Promise<Response> {
    const result = await MenuConfigService.get(c.get("clientId"));
    return handleResult(c, result);
  }

  static async create(c: AdminMenuConfigContext): Promise<Response> {
    const body = await readJsonBody(c, MenuConfigFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      createMenuConfigInputSchema,
      body.value,
      MENU_CONFIG_FIELD_ERROR_MAP,
      MenuConfigFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuConfigService.create(
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  static async update(c: AdminMenuConfigContext): Promise<Response> {
    const body = await readJsonBody(c, MenuConfigFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      updateMenuConfigInputSchema,
      body.value,
      MENU_CONFIG_FIELD_ERROR_MAP,
      MenuConfigFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuConfigService.update(
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }
}
