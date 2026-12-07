import { Hono, type Context, type Env } from "hono";
import { handleResult } from "../../../common/controller.ts";
import { Validation } from "../../../common/validation.ts";
import { AdminController } from "../../admin/controller.ts";
import {
  createAddonInputSchema,
  idParamSchema,
  linkProductAddonInputSchema,
  productAddonParamSchema,
  productIdParamSchema,
  reorderProductAddonsInputSchema,
  updateAddonInputSchema,
} from "../dtos/menu-write-dto.ts";
import { MENU_FIELD_ERROR_MAP, MenuFieldErrors } from "../errors.ts";
import { MenuService } from "../service.ts";
import { readJsonBody, type ClientContext } from "./helpers.ts";

type AddonIdContext = Context<Env, "/:clientId/admin/menu/addons/:id">;
type ProductSubContext = Context<
  Env,
  "/:clientId/admin/menu/products/:productId/*"
>;
type ProductAddonIdContext = Context<
  Env,
  "/:clientId/admin/menu/products/:productId/addons/:addonId"
>;

export class MenuAddonController {
  static routes(): Hono {
    const router = new Hono();

    router.get(
      "/:clientId/admin/menu/addons",
      AdminController.requireAdmin,
      MenuAddonController.listAddons
    );
    router.post(
      "/:clientId/admin/menu/addons",
      AdminController.requireAdmin,
      MenuAddonController.createAddon
    );
    router.patch(
      "/:clientId/admin/menu/addons/:id",
      AdminController.requireAdmin,
      MenuAddonController.updateAddon
    );
    router.delete(
      "/:clientId/admin/menu/addons/:id",
      AdminController.requireAdmin,
      MenuAddonController.deleteAddon
    );
    router.post(
      "/:clientId/admin/menu/products/:productId/addons",
      AdminController.requireAdmin,
      MenuAddonController.linkProductAddon
    );
    router.post(
      "/:clientId/admin/menu/products/:productId/addons/reorder",
      AdminController.requireAdmin,
      MenuAddonController.reorderProductAddons
    );
    router.delete(
      "/:clientId/admin/menu/products/:productId/addons/:addonId",
      AdminController.requireAdmin,
      MenuAddonController.unlinkProductAddon
    );

    return router;
  }

  /**
   * @name GET /api/:clientId/admin/menu/addons
   * @returns {Response} 200 - MenuAddOnDto[]
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async listAddons(c: ClientContext): Promise<Response> {
    const result = await MenuService.addons.listAddons(c.req.param("clientId"));
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/addons
   * @returns {Response} 200 - MenuAddOnDto
   * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_LONG" | "PRICE_REQUIRED" | "PRICE_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async createAddon(c: ClientContext): Promise<Response> {
    const body = await readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      createAddonInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.addons.createAddon(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name PATCH /api/:clientId/admin/menu/addons/:id
   * @returns {Response} 200 - MenuAddOnDto
   * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_LONG" | "PRICE_REQUIRED" | "PRICE_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "ADDON_NOT_FOUND" }
   */
  static async updateAddon(c: AddonIdContext): Promise<Response> {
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
      updateAddonInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.addons.updateAddon(
      c.req.param("clientId"),
      params.value.id,
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientId/admin/menu/addons/:id
   * @returns {Response} 200 - { deleted: number, productCount: number }
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "ADDON_NOT_FOUND" }
   */
  static async deleteAddon(c: AddonIdContext): Promise<Response> {
    const params = Validation.parse(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const result = await MenuService.addons.deleteAddon(
      c.req.param("clientId"),
      params.value.id
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/products/:productId/addons
   * @returns {Response} 200 - MenuProductAddOnDto
   * @returns {Response} 400 - { errorCode: "ADDON_ID_REQUIRED" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" | "ADDON_NOT_FOUND" }
   * @returns {Response} 409 - { errorCode: "ADDON_ALREADY_LINKED" }
   */
  static async linkProductAddon(c: ProductSubContext): Promise<Response> {
    const params = Validation.parse(
      productIdParamSchema,
      { productId: c.req.param("productId") },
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
      linkProductAddonInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.addons.linkProductAddon(
      c.req.param("clientId"),
      params.value.productId,
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientId/admin/menu/products/:productId/addons/:addonId
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" | "ADDON_NOT_FOUND" }
   */
  static async unlinkProductAddon(c: ProductAddonIdContext): Promise<Response> {
    const params = Validation.parse(
      productAddonParamSchema,
      {
        productId: c.req.param("productId"),
        addonId: c.req.param("addonId"),
      },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const result = await MenuService.addons.unlinkProductAddon(
      c.req.param("clientId"),
      params.value.productId,
      params.value.addonId
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/products/:productId/addons/reorder
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" }
   */
  static async reorderProductAddons(c: ProductSubContext): Promise<Response> {
    const params = Validation.parse(
      productIdParamSchema,
      { productId: c.req.param("productId") },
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
      reorderProductAddonsInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.addons.reorderProductAddons(
      c.req.param("clientId"),
      params.value.productId,
      parsed.value
    );
    return handleResult(c, result);
  }
}
