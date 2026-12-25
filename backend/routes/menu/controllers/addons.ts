import { Hono, type Context } from "hono";
import { handleResult, readJsonBody } from "../../../common/http.ts";
import { parseInput } from "../../../common/validation.ts";
import { USER_PERMISSIONS } from "../../../models/users.ts";
import { AuthController, type AuthContextEnv } from "../../auth/controller.ts";
import {
  createManyMenuAddonsInputSchema,
  createMenuAddonInputSchema,
  updateManyMenuAddonsInputSchema,
  updateMenuAddonInputSchema,
} from "../dtos/write/addons.ts";
import { deleteIdsInputSchema, idParamSchema } from "../dtos/write/_helpers.ts";
import {
  MENU_ADDON_FIELD_ERROR_MAP,
  MenuAddonFieldErrors,
} from "../errors/addons.ts";
import { MenuAddonService } from "../services/addons.ts";

type AdminMenuAddonContext = Context<AuthContextEnv, "/:clientPath/*">;
type AdminMenuAddonItemContext = Context<
  AuthContextEnv,
  "/:clientPath/admin/menu/addons/:id"
>;

export class MenuAddonController {
  static routes(): Hono<AuthContextEnv> {
    const router = new Hono<AuthContextEnv>();

    /**
     * @name GET /api/:clientPath/admin/menu/addons
     * @returns {Response} 200 - MenuAddonDto[]
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/addons",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuAddonController.list
    );

    /**
     * @name GET /api/:clientPath/admin/menu/addons/:id
     * @returns {Response} 200 - MenuAddonDto
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "ADDON_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/addons/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuAddonController.getById
    );

    /**
     * @name POST /api/:clientPath/admin/menu/addons
     * @returns {Response} 200 - MenuAddonDto
     * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_SHORT" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_SHORT" | "NAME_AR_TOO_LONG" | "PRICE_REQUIRED" | "PRICE_INVALID" | "IS_AVAILABLE_INVALID" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     * @returns {Response} 409 - { errorCode: "ADDON_NAME_TAKEN" }
     */
    router.post(
      "/:clientPath/admin/menu/addons",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuAddonController.create
    );

    /**
     * @name POST /api/:clientPath/admin/menu/addons/bulk
     * @returns {Response} 200 - MenuAddonDto[]
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     * @returns {Response} 409 - { errorCode: "ADDON_NAME_TAKEN" }
     */
    router.post(
      "/:clientPath/admin/menu/addons/bulk",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuAddonController.createMany
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/addons/bulk
     * @returns {Response} 200 - MenuAddonDto[]
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "ADDON_NOT_FOUND" }
     * @returns {Response} 409 - { errorCode: "ADDON_NAME_TAKEN" }
     */
    router.patch(
      "/:clientPath/admin/menu/addons/bulk",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuAddonController.updateMany
    );

    /**
     * @name POST /api/:clientPath/admin/menu/addons/delete
     * @returns {Response} 200 - DeletedCountDto
     * @returns {Response} 400 - { errorCode: "NO_IDS_PROVIDED" | "TOO_MANY_IDS" | "INVALID_IDS" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/addons/delete",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuAddonController.deleteMany
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/addons/:id
     * @returns {Response} 200 - MenuAddonDto
     * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_SHORT" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_SHORT" | "NAME_AR_TOO_LONG" | "PRICE_REQUIRED" | "PRICE_INVALID" | "IS_AVAILABLE_INVALID" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "ADDON_NOT_FOUND" }
     * @returns {Response} 409 - { errorCode: "ADDON_NAME_TAKEN" }
     */
    router.patch(
      "/:clientPath/admin/menu/addons/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuAddonController.update
    );

    /**
     * @name DELETE /api/:clientPath/admin/menu/addons/:id
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "ADDON_NOT_FOUND" }
     */
    router.delete(
      "/:clientPath/admin/menu/addons/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuAddonController.delete
    );

    return router;
  }

  static async list(c: AdminMenuAddonContext): Promise<Response> {
    const result = await MenuAddonService.list(c.get("clientId"));
    return handleResult(c, result);
  }

  static async getById(c: AdminMenuAddonItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_ADDON_FIELD_ERROR_MAP,
      MenuAddonFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const result = await MenuAddonService.getById(
      c.get("clientId"),
      parsedId.value.id
    );
    return handleResult(c, result);
  }

  static async create(c: AdminMenuAddonContext): Promise<Response> {
    const body = await readJsonBody(c, MenuAddonFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      createMenuAddonInputSchema,
      body.value,
      MENU_ADDON_FIELD_ERROR_MAP,
      MenuAddonFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuAddonService.create(
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  static async createMany(c: AdminMenuAddonContext): Promise<Response> {
    const body = await readJsonBody(c, MenuAddonFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      createManyMenuAddonsInputSchema,
      body.value,
      MENU_ADDON_FIELD_ERROR_MAP,
      MenuAddonFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuAddonService.createMany(
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  static async update(c: AdminMenuAddonItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_ADDON_FIELD_ERROR_MAP,
      MenuAddonFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const body = await readJsonBody(c, MenuAddonFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsedBody = parseInput(
      updateMenuAddonInputSchema,
      body.value,
      MENU_ADDON_FIELD_ERROR_MAP,
      MenuAddonFieldErrors.InvalidInput
    );
    if (!parsedBody.isSuccess) {
      return handleResult(c, parsedBody);
    }

    const result = await MenuAddonService.update(
      c.get("clientId"),
      parsedId.value.id,
      parsedBody.value
    );
    return handleResult(c, result);
  }

  static async updateMany(c: AdminMenuAddonContext): Promise<Response> {
    const body = await readJsonBody(c, MenuAddonFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      updateManyMenuAddonsInputSchema,
      body.value,
      MENU_ADDON_FIELD_ERROR_MAP,
      MenuAddonFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuAddonService.updateMany(
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  static async delete(c: AdminMenuAddonItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_ADDON_FIELD_ERROR_MAP,
      MenuAddonFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const result = await MenuAddonService.delete(
      c.get("clientId"),
      parsedId.value.id
    );
    return handleResult(c, result);
  }

  static async deleteMany(c: AdminMenuAddonContext): Promise<Response> {
    const body = await readJsonBody(c, MenuAddonFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      deleteIdsInputSchema,
      body.value,
      MENU_ADDON_FIELD_ERROR_MAP,
      MenuAddonFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuAddonService.deleteMany(
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }
}
