import { Hono, type Context, type Env } from "hono";
import { handleResult } from "../../../common/controller.ts";
import { Validation } from "../../../common/validation.ts";
import { AdminController } from "../../admin/controller.ts";
import {
  createPriceOptionInputSchema,
  productChildIdParamSchema,
  productIdParamSchema,
  reorderIdsInputSchema,
  updatePriceOptionInputSchema,
} from "../dtos/menu-write-dto.ts";
import { MENU_FIELD_ERROR_MAP, MenuFieldErrors } from "../errors.ts";
import { MenuService } from "../service.ts";
import { readJsonBody } from "./helpers.ts";

type ProductSubContext = Context<
  Env,
  "/:clientId/admin/menu/products/:productId/*"
>;
type PriceOptionIdContext = Context<
  Env,
  "/:clientId/admin/menu/products/:productId/prices/:id"
>;

export class MenuPriceController {
  static routes(): Hono {
    const router = new Hono();

    router.post(
      "/:clientId/admin/menu/products/:productId/prices",
      AdminController.requireAdmin,
      MenuPriceController.createPriceOption
    );
    router.post(
      "/:clientId/admin/menu/products/:productId/prices/reorder",
      AdminController.requireAdmin,
      MenuPriceController.reorderPriceOptions
    );
    router.patch(
      "/:clientId/admin/menu/products/:productId/prices/:id",
      AdminController.requireAdmin,
      MenuPriceController.updatePriceOption
    );
    router.delete(
      "/:clientId/admin/menu/products/:productId/prices/:id",
      AdminController.requireAdmin,
      MenuPriceController.deletePriceOption
    );

    return router;
  }

  /**
   * @name POST /api/:clientId/admin/menu/products/:productId/prices
   * @returns {Response} 200 - MenuPriceDto
   * @returns {Response} 400 - { errorCode: "PRICE_REQUIRED" | "PRICE_INVALID" | "DISCOUNT_INVALID" | "NAME_EN_TOO_LONG" | "NAME_AR_TOO_LONG" | "DISCOUNT_EXCEEDS_PRICE" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" }
   */
  static async createPriceOption(c: ProductSubContext): Promise<Response> {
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
      createPriceOptionInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.prices.createPriceOption(
      c.req.param("clientId"),
      params.value.productId,
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name PATCH /api/:clientId/admin/menu/products/:productId/prices/:id
   * @returns {Response} 200 - MenuPriceDto
   * @returns {Response} 400 - { errorCode: "PRICE_REQUIRED" | "PRICE_INVALID" | "DISCOUNT_INVALID" | "NAME_EN_TOO_LONG" | "NAME_AR_TOO_LONG" | "DISCOUNT_EXCEEDS_PRICE" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" | "PRICE_OPTION_NOT_FOUND" }
   */
  static async updatePriceOption(c: PriceOptionIdContext): Promise<Response> {
    const params = Validation.parse(
      productChildIdParamSchema,
      {
        productId: c.req.param("productId"),
        id: c.req.param("id"),
      },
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
      updatePriceOptionInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.prices.updatePriceOption(
      c.req.param("clientId"),
      params.value.productId,
      params.value.id,
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientId/admin/menu/products/:productId/prices/:id
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" | "PRICE_OPTION_NOT_FOUND" }
   */
  static async deletePriceOption(c: PriceOptionIdContext): Promise<Response> {
    const params = Validation.parse(
      productChildIdParamSchema,
      {
        productId: c.req.param("productId"),
        id: c.req.param("id"),
      },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const result = await MenuService.prices.deletePriceOption(
      c.req.param("clientId"),
      params.value.productId,
      params.value.id
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/products/:productId/prices/reorder
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" }
   */
  static async reorderPriceOptions(c: ProductSubContext): Promise<Response> {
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
      reorderIdsInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.prices.reorderPriceOptions(
      c.req.param("clientId"),
      params.value.productId,
      parsed.value
    );
    return handleResult(c, result);
  }
}
