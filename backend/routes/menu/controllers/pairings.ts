import { Hono, type Context } from "hono";
import { handleResult, readJsonBody } from "../../../common/http.ts";
import { parseInput } from "../../../common/validation.ts";
import { USER_PERMISSIONS } from "../../../models/users.ts";
import { AuthController } from "../../auth/controller.ts";
import { deleteIdsInputSchema, idParamSchema } from "../dtos/write/_lib.ts";
import {
  createManyMenuPairingsInputSchema,
  createMenuPairingInputSchema,
  reorderMenuPairingsInputSchema,
  updateManyMenuPairingsInputSchema,
  updateMenuPairingInputSchema,
} from "../dtos/write/pairings.ts";
import {
  MENU_PAIRING_FIELD_ERROR_MAP,
  MenuPairingFieldErrors,
} from "../errors/pairings.ts";
import { MenuPairingService } from "../services/pairings.ts";
import { MenuConfigController, type MenuConfigContextEnv } from "./config.ts";

type AdminMenuPairingContext = Context<MenuConfigContextEnv>;
type AdminMenuPairingItemContext = Context<
  MenuConfigContextEnv,
  "/:clientPath/admin/menu/pairings/:id"
>;

export class MenuPairingController {
  static routes(): Hono<MenuConfigContextEnv> {
    const router = new Hono<MenuConfigContextEnv>();

    /**
     * @name GET /api/:clientPath/admin/menu/pairings
     * @returns {Response} 200 - MenuPairingDto[]
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/pairings",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPairingController.list
    );

    /**
     * @name GET /api/:clientPath/admin/menu/pairings/:id
     * @returns {Response} 200 - MenuPairingDto
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PAIRING_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/pairings/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPairingController.getById
    );

    /**
     * @name POST /api/:clientPath/admin/menu/pairings
     * @returns {Response} 200 - MenuPairingDto
     * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_SHORT" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_SHORT" | "NAME_AR_TOO_LONG" | "PRICE_REQUIRED" | "PRICE_INVALID" | "DISCOUNT_INVALID" | "DISCOUNT_EXCEEDS_PRICE" | "IS_AVAILABLE_INVALID" | "ITEMS_INVALID" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/pairings",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPairingController.create
    );

    /**
     * @name POST /api/:clientPath/admin/menu/pairings/bulk
     * @returns {Response} 200 - MenuPairingDto[]
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/pairings/bulk",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPairingController.createMany
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/pairings/bulk
     * @returns {Response} 200 - MenuPairingDto[]
     * @returns {Response} 400 - { errorCode: "DISCOUNT_EXCEEDS_PRICE" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PAIRING_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     */
    router.patch(
      "/:clientPath/admin/menu/pairings/bulk",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPairingController.updateMany
    );

    /**
     * @name POST /api/:clientPath/admin/menu/pairings/delete
     * @returns {Response} 200 - { deleted: number }
     * @returns {Response} 400 - { errorCode: "NO_IDS_PROVIDED" | "TOO_MANY_IDS" | "INVALID_IDS" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/pairings/delete",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPairingController.deleteMany
    );

    /**
     * @name POST /api/:clientPath/admin/menu/pairings/reorder
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "INVALID_IDS" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/pairings/reorder",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPairingController.reorder
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/pairings/:id
     * @returns {Response} 200 - MenuPairingDto
     * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_SHORT" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_SHORT" | "NAME_AR_TOO_LONG" | "PRICE_REQUIRED" | "PRICE_INVALID" | "DISCOUNT_INVALID" | "DISCOUNT_EXCEEDS_PRICE" | "IS_AVAILABLE_INVALID" | "ITEMS_INVALID" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PAIRING_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     */
    router.patch(
      "/:clientPath/admin/menu/pairings/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPairingController.update
    );

    /**
     * @name DELETE /api/:clientPath/admin/menu/pairings/:id
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PAIRING_NOT_FOUND" }
     */
    router.delete(
      "/:clientPath/admin/menu/pairings/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPairingController.delete
    );

    return router;
  }

  static async list(c: AdminMenuPairingContext): Promise<Response> {
    const result = await MenuPairingService.list(c.get("menuConfig").id);
    return handleResult(c, result);
  }

  static async getById(c: AdminMenuPairingItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      {},
      MenuPairingFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const result = await MenuPairingService.getById(
      c.get("menuConfig").id,
      parsedId.value.id
    );
    return handleResult(c, result);
  }

  static async create(c: AdminMenuPairingContext): Promise<Response> {
    const body = await readJsonBody(c, MenuPairingFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      createMenuPairingInputSchema,
      body.value,
      MENU_PAIRING_FIELD_ERROR_MAP,
      MenuPairingFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuPairingService.create(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  static async createMany(c: AdminMenuPairingContext): Promise<Response> {
    const body = await readJsonBody(c, MenuPairingFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      createManyMenuPairingsInputSchema,
      body.value,
      {},
      MenuPairingFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuPairingService.createMany(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  static async update(c: AdminMenuPairingItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      {},
      MenuPairingFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const body = await readJsonBody(c, MenuPairingFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsedBody = parseInput(
      updateMenuPairingInputSchema,
      body.value,
      MENU_PAIRING_FIELD_ERROR_MAP,
      MenuPairingFieldErrors.InvalidInput
    );
    if (!parsedBody.isSuccess) {
      return handleResult(c, parsedBody);
    }

    const result = await MenuPairingService.update(
      c.get("menuConfig").id,
      parsedId.value.id,
      parsedBody.value
    );
    return handleResult(c, result);
  }

  static async updateMany(c: AdminMenuPairingContext): Promise<Response> {
    const body = await readJsonBody(c, MenuPairingFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      updateManyMenuPairingsInputSchema,
      body.value,
      {},
      MenuPairingFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuPairingService.updateMany(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  static async delete(c: AdminMenuPairingItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      {},
      MenuPairingFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const result = await MenuPairingService.delete(
      c.get("menuConfig").id,
      parsedId.value.id
    );
    return handleResult(c, result);
  }

  static async deleteMany(c: AdminMenuPairingContext): Promise<Response> {
    const body = await readJsonBody(c, MenuPairingFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      deleteIdsInputSchema,
      body.value,
      MENU_PAIRING_FIELD_ERROR_MAP,
      MenuPairingFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuPairingService.deleteMany(
      c.get("menuConfig").id,
      parsed.value.ids
    );
    return handleResult(c, result);
  }

  static async reorder(c: AdminMenuPairingContext): Promise<Response> {
    const body = await readJsonBody(c, MenuPairingFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      reorderMenuPairingsInputSchema,
      body.value,
      MENU_PAIRING_FIELD_ERROR_MAP,
      MenuPairingFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuPairingService.reorder(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }
}
