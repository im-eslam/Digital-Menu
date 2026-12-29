import { Hono, type Context } from "hono";
import { handleResult, readJsonBody } from "../../../common/http.ts";
import { parseInput } from "../../../common/validation.ts";
import { USER_PERMISSIONS } from "../../../models/users.ts";
import { AuthController, type AuthContextEnv } from "../../auth/controller.ts";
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

type AdminMenuPairingContext = Context<AuthContextEnv, "/:clientPath/*">;
type AdminMenuPairingItemContext = Context<
  AuthContextEnv,
  "/:clientPath/admin/menu/pairings/:id"
>;

export class MenuPairingController {
  static routes(): Hono<AuthContextEnv> {
    const router = new Hono<AuthContextEnv>();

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
      MenuPairingController.list
    );

    /**
     * @name GET /api/:clientPath/admin/menu/pairings/:id
     * @returns {Response} 200 - MenuPairingDto
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "PAIRING_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/pairings/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuPairingController.getById
    );

    /**
     * @name POST /api/:clientPath/admin/menu/pairings
     * @returns {Response} 200 - MenuPairingDto
     * @returns {Response} 400 - { errorCode: "PRICE_REQUIRED" | "PRICE_INVALID" | "DISCOUNT_INVALID" | "DISCOUNT_EXCEEDS_PRICE" | "ITEMS_INVALID" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/pairings",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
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
      MenuPairingController.createMany
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/pairings/bulk
     * @returns {Response} 200 - MenuPairingDto[]
     * @returns {Response} 400 - { errorCode: "DISCOUNT_EXCEEDS_PRICE" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "PAIRING_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     */
    router.patch(
      "/:clientPath/admin/menu/pairings/bulk",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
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
      MenuPairingController.reorder
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/pairings/:id
     * @returns {Response} 200 - MenuPairingDto
     * @returns {Response} 400 - { errorCode: "PRICE_REQUIRED" | "PRICE_INVALID" | "DISCOUNT_INVALID" | "DISCOUNT_EXCEEDS_PRICE" | "ITEMS_INVALID" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "PAIRING_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     */
    router.patch(
      "/:clientPath/admin/menu/pairings/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuPairingController.update
    );

    /**
     * @name DELETE /api/:clientPath/admin/menu/pairings/:id
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "PAIRING_NOT_FOUND" }
     */
    router.delete(
      "/:clientPath/admin/menu/pairings/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuPairingController.delete
    );

    return router;
  }

  static async list(c: AdminMenuPairingContext): Promise<Response> {
    const result = await MenuPairingService.list(c.get("clientId"));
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
      c.get("clientId"),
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
      c.get("clientId"),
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
      c.get("clientId"),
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
      c.get("clientId"),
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
      c.get("clientId"),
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
      c.get("clientId"),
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
      c.get("clientId"),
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
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }
}
