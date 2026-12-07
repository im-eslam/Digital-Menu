import { Hono, type Context, type Env } from "hono";
import { handleResult } from "../../../common/controller.ts";
import { Validation } from "../../../common/validation.ts";
import { AdminController } from "../../admin/controller.ts";
import {
  addPairingItemInputSchema,
  createPairingInputSchema,
  idParamSchema,
  pairingItemParamSchema,
  reorderIdsInputSchema,
  reorderProductIdsInputSchema,
  updatePairingInputSchema,
} from "../dtos/menu-write-dto.ts";
import { MENU_FIELD_ERROR_MAP, MenuFieldErrors } from "../errors.ts";
import { MenuService } from "../service.ts";
import { readJsonBody, type ClientContext } from "./helpers.ts";

type PairingIdContext = Context<Env, "/:clientId/admin/menu/pairings/:id">;
type PairingSubContext = Context<Env, "/:clientId/admin/menu/pairings/:id/*">;
type PairingItemIdContext = Context<
  Env,
  "/:clientId/admin/menu/pairings/:id/items/:productId"
>;

export class MenuPairingController {
  static routes(): Hono {
    const router = new Hono();

    router.get(
      "/:clientId/admin/menu/pairings",
      AdminController.requireAdmin,
      MenuPairingController.listPairings
    );
    router.post(
      "/:clientId/admin/menu/pairings",
      AdminController.requireAdmin,
      MenuPairingController.createPairing
    );
    router.post(
      "/:clientId/admin/menu/pairings/reorder",
      AdminController.requireAdmin,
      MenuPairingController.reorderPairings
    );
    router.patch(
      "/:clientId/admin/menu/pairings/:id",
      AdminController.requireAdmin,
      MenuPairingController.updatePairing
    );
    router.delete(
      "/:clientId/admin/menu/pairings/:id",
      AdminController.requireAdmin,
      MenuPairingController.deletePairing
    );
    router.post(
      "/:clientId/admin/menu/pairings/:id/items",
      AdminController.requireAdmin,
      MenuPairingController.addPairingItem
    );
    router.post(
      "/:clientId/admin/menu/pairings/:id/items/reorder",
      AdminController.requireAdmin,
      MenuPairingController.reorderPairingItems
    );
    router.delete(
      "/:clientId/admin/menu/pairings/:id/items/:productId",
      AdminController.requireAdmin,
      MenuPairingController.removePairingItem
    );

    return router;
  }

  /**
   * @name GET /api/:clientId/admin/menu/pairings
   * @returns {Response} 200 - MenuPairingDto[]
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async listPairings(c: ClientContext): Promise<Response> {
    const result = await MenuService.pairings.listPairings(
      c.req.param("clientId")
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/pairings
   * @returns {Response} 200 - MenuPairingDto
   * @returns {Response} 400 - { errorCode: "PRICE_REQUIRED" | "PRICE_INVALID" | "DISCOUNT_INVALID" | "ITEMS_REQUIRED" | "TOO_FEW_ITEMS" | "DISCOUNT_EXCEEDS_PRICE" | "INVALID_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
   */
  static async createPairing(c: ClientContext): Promise<Response> {
    const body = await readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      createPairingInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.pairings.createPairing(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name PATCH /api/:clientId/admin/menu/pairings/:id
   * @returns {Response} 200 - MenuPairingDto
   * @returns {Response} 400 - { errorCode: "PRICE_REQUIRED" | "PRICE_INVALID" | "DISCOUNT_INVALID" | "DISCOUNT_EXCEEDS_PRICE" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PAIRING_NOT_FOUND" }
   */
  static async updatePairing(c: PairingIdContext): Promise<Response> {
    const params = Validation.parse(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const body = await readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      updatePairingInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.pairings.updatePairing(
      c.req.param("clientId"),
      params.value.id,
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientId/admin/menu/pairings/:id
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PAIRING_NOT_FOUND" }
   */
  static async deletePairing(c: PairingIdContext): Promise<Response> {
    const params = Validation.parse(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const result = await MenuService.pairings.deletePairing(
      c.req.param("clientId"),
      params.value.id
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/pairings/reorder
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async reorderPairings(c: ClientContext): Promise<Response> {
    const body = await readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      reorderIdsInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.pairings.reorderPairings(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/pairings/:id/items
   * @returns {Response} 200 - { pairingId: number, productId: number, sortOrder: number }
   * @returns {Response} 400 - { errorCode: "PRODUCT_ID_REQUIRED" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PAIRING_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
   * @returns {Response} 409 - { errorCode: "PAIRING_ITEM_ALREADY_EXISTS" }
   */
  static async addPairingItem(c: PairingSubContext): Promise<Response> {
    const params = Validation.parse(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const body = await readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      addPairingItemInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.pairings.addPairingItem(
      c.req.param("clientId"),
      params.value.id,
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientId/admin/menu/pairings/:id/items/:productId
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PAIRING_NOT_FOUND" | "PAIRING_ITEM_NOT_FOUND" }
   */
  static async removePairingItem(c: PairingItemIdContext): Promise<Response> {
    const params = Validation.parse(
      pairingItemParamSchema,
      {
        id: c.req.param("id"),
        productId: c.req.param("productId"),
      },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const result = await MenuService.pairings.removePairingItem(
      c.req.param("clientId"),
      params.value.id,
      params.value.productId
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/pairings/:id/items/reorder
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PAIRING_NOT_FOUND" }
   */
  static async reorderPairingItems(c: PairingSubContext): Promise<Response> {
    const params = Validation.parse(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const body = await readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      reorderProductIdsInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.pairings.reorderPairingItems(
      c.req.param("clientId"),
      params.value.id,
      parsed.value
    );
    return handleResult(c, result);
  }
}
