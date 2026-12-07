import { Hono, type Context, type Env } from "hono";
import { handleResult } from "../../../common/controller.ts";
import { Validation } from "../../../common/validation.ts";
import { AdminController } from "../../admin/controller.ts";
import {
  createProductInputSchema,
  idParamSchema,
  imageUploadInputSchema,
  listProductsQuerySchema,
  reorderProductsInputSchema,
  updateProductInputSchema,
} from "../dtos/menu-write-dto.ts";
import { MENU_FIELD_ERROR_MAP, MenuFieldErrors } from "../errors.ts";
import { MenuService } from "../service.ts";
import {
  IMAGE_BODY_LIMIT,
  readImageField,
  readJsonBody,
  type ClientContext,
} from "./helpers.ts";

type ProductIdContext = Context<Env, "/:clientId/admin/menu/products/:id">;
type ProductImageContext = Context<
  Env,
  "/:clientId/admin/menu/products/:id/image"
>;

export class MenuProductController {
  static routes(): Hono {
    const router = new Hono();

    router.get(
      "/:clientId/admin/menu/products",
      AdminController.requireAdmin,
      MenuProductController.listProducts
    );
    router.post(
      "/:clientId/admin/menu/products",
      AdminController.requireAdmin,
      MenuProductController.createProduct
    );
    router.post(
      "/:clientId/admin/menu/products/reorder",
      AdminController.requireAdmin,
      MenuProductController.reorderProducts
    );
    router.patch(
      "/:clientId/admin/menu/products/:id",
      AdminController.requireAdmin,
      MenuProductController.updateProduct
    );
    router.delete(
      "/:clientId/admin/menu/products/:id",
      AdminController.requireAdmin,
      MenuProductController.deleteProduct
    );
    router.post(
      "/:clientId/admin/menu/products/:id/image",
      IMAGE_BODY_LIMIT,
      AdminController.requireAdmin,
      MenuProductController.uploadProductImage
    );

    return router;
  }

  /**
   * @name GET /api/:clientId/admin/menu/products
   * @returns {Response} 200 - MenuProductDto[]
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async listProducts(c: ClientContext): Promise<Response> {
    const parsed = Validation.parse(
      listProductsQuerySchema,
      c.req.query(),
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.products.listProducts(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/products
   * @returns {Response} 200 - MenuProductDto
   * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_LONG" | "CATEGORY_ID_REQUIRED" | "IS_SINGLE_PRICE_REQUIRED" | "DESCRIPTION_EN_TOO_LONG" | "DESCRIPTION_AR_TOO_LONG" | "AVAILABILITY_INVALID" | "BADGE_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CATEGORY_NOT_FOUND" }
   */
  static async createProduct(c: ClientContext): Promise<Response> {
    const body = await readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      createProductInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.products.createProduct(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name PATCH /api/:clientId/admin/menu/products/:id
   * @returns {Response} 200 - MenuProductDto
   * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_LONG" | "CATEGORY_ID_REQUIRED" | "IS_SINGLE_PRICE_REQUIRED" | "DESCRIPTION_EN_TOO_LONG" | "DESCRIPTION_AR_TOO_LONG" | "AVAILABILITY_INVALID" | "BADGE_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" | "CATEGORY_NOT_FOUND" }
   */
  static async updateProduct(c: ProductIdContext): Promise<Response> {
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
      updateProductInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.products.updateProduct(
      c.req.param("clientId"),
      params.value.id,
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientId/admin/menu/products/:id
   * @returns {Response} 200 - { deleted: number, usedInPairings: number, usedAsRelated: number, isSignature: boolean }
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" }
   */
  static async deleteProduct(c: ProductIdContext): Promise<Response> {
    const params = Validation.parse(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const result = await MenuService.products.deleteProduct(
      c.req.param("clientId"),
      params.value.id
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/products/:id/image
   * @returns {Response} 200 - MenuProductDto
   * @returns {Response} 400 - { errorCode: "IMAGE_REQUIRED" | "IMAGE_INVALID_TYPE" | "IMAGE_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" }
   * @returns {Response} 413 - { errorCode: "GLOBAL_PAYLOAD_TOO_LARGE" }
   */
  static async uploadProductImage(c: ProductImageContext): Promise<Response> {
    const params = Validation.parse(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const form = await readImageField(c);
    if (!form.isSuccess) {
      return handleResult(c, form);
    }

    const parsed = Validation.parse(
      imageUploadInputSchema,
      { file: form.value },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.products.uploadProductImage(
      c.req.param("clientId"),
      params.value.id,
      parsed.value.file
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/products/reorder
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "CATEGORY_ID_REQUIRED" | "INVALID_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CATEGORY_NOT_FOUND" }
   */
  static async reorderProducts(c: ClientContext): Promise<Response> {
    const body = await readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      reorderProductsInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.products.reorderProducts(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }
}
