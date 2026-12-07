import { Hono, type Context, type Env } from "hono";
import { handleResult } from "../../../common/controller.ts";
import { Validation } from "../../../common/validation.ts";
import { AdminController } from "../../admin/controller.ts";
import {
  linkRelatedProductInputSchema,
  productIdParamSchema,
  productRelatedParamSchema,
  reorderRelatedProductsInputSchema,
} from "../dtos/menu-write-dto.ts";
import { MENU_FIELD_ERROR_MAP, MenuFieldErrors } from "../errors.ts";
import { MenuService } from "../service.ts";
import { readJsonBody } from "./helpers.ts";

type ProductSubContext = Context<
  Env,
  "/:clientId/admin/menu/products/:productId/*"
>;
type ProductRelatedIdContext = Context<
  Env,
  "/:clientId/admin/menu/products/:productId/related/:relatedProductId"
>;

export class MenuRelatedController {
  static routes(): Hono {
    const router = new Hono();

    router.post(
      "/:clientId/admin/menu/products/:productId/related",
      AdminController.requireAdmin,
      MenuRelatedController.linkRelatedProduct
    );
    router.post(
      "/:clientId/admin/menu/products/:productId/related/reorder",
      AdminController.requireAdmin,
      MenuRelatedController.reorderRelatedProducts
    );
    router.delete(
      "/:clientId/admin/menu/products/:productId/related/:relatedProductId",
      AdminController.requireAdmin,
      MenuRelatedController.unlinkRelatedProduct
    );

    return router;
  }

  /**
   * @name POST /api/:clientId/admin/menu/products/:productId/related
   * @returns {Response} 200 - { productId: number, relatedProductId: number, sortOrder: number }
   * @returns {Response} 400 - { errorCode: "RELATED_PRODUCT_ID_REQUIRED" | "CANNOT_RELATE_SELF" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" }
   * @returns {Response} 409 - { errorCode: "RELATED_PRODUCT_ALREADY_EXISTS" }
   */
  static async linkRelatedProduct(c: ProductSubContext): Promise<Response> {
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
      linkRelatedProductInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.related.linkRelatedProduct(
      c.req.param("clientId"),
      params.value.productId,
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientId/admin/menu/products/:productId/related/:relatedProductId
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" | "RELATED_PRODUCT_NOT_FOUND" }
   */
  static async unlinkRelatedProduct(
    c: ProductRelatedIdContext
  ): Promise<Response> {
    const params = Validation.parse(
      productRelatedParamSchema,
      {
        productId: c.req.param("productId"),
        relatedProductId: c.req.param("relatedProductId"),
      },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const result = await MenuService.related.unlinkRelatedProduct(
      c.req.param("clientId"),
      params.value.productId,
      params.value.relatedProductId
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/products/:productId/related/reorder
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" }
   */
  static async reorderRelatedProducts(c: ProductSubContext): Promise<Response> {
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
      reorderRelatedProductsInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.related.reorderRelatedProducts(
      c.req.param("clientId"),
      params.value.productId,
      parsed.value
    );
    return handleResult(c, result);
  }
}
