import { Hono, type Context, type Env } from "hono";
import { handleResult } from "../../../common/controller.ts";
import { Validation } from "../../../common/validation.ts";
import { AdminController } from "../../admin/controller.ts";
import {
  addSignatureInputSchema,
  productIdParamSchema,
  reorderProductIdsInputSchema,
} from "../dtos/menu-write-dto.ts";
import { MENU_FIELD_ERROR_MAP, MenuFieldErrors } from "../errors.ts";
import { MenuService } from "../service.ts";
import { readJsonBody, type ClientContext } from "./helpers.ts";

type SignatureProductIdContext = Context<
  Env,
  "/:clientId/admin/menu/signatures/:productId"
>;

export class MenuSignatureController {
  static routes(): Hono {
    const router = new Hono();

    router.get(
      "/:clientId/admin/menu/signatures",
      AdminController.requireAdmin,
      MenuSignatureController.listSignatures
    );
    router.post(
      "/:clientId/admin/menu/signatures",
      AdminController.requireAdmin,
      MenuSignatureController.addSignature
    );
    router.post(
      "/:clientId/admin/menu/signatures/reorder",
      AdminController.requireAdmin,
      MenuSignatureController.reorderSignatures
    );
    router.delete(
      "/:clientId/admin/menu/signatures/:productId",
      AdminController.requireAdmin,
      MenuSignatureController.removeSignature
    );

    return router;
  }

  /**
   * @name GET /api/:clientId/admin/menu/signatures
   * @returns {Response} 200 - number[]
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async listSignatures(c: ClientContext): Promise<Response> {
    const result = await MenuService.signatures.listSignatures(
      c.req.param("clientId")
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/signatures
   * @returns {Response} 200 - { productId: number, sortOrder: number }
   * @returns {Response} 400 - { errorCode: "PRODUCT_ID_REQUIRED" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "PRODUCT_NOT_FOUND" }
   * @returns {Response} 409 - { errorCode: "SIGNATURE_ALREADY_EXISTS" }
   */
  static async addSignature(c: ClientContext): Promise<Response> {
    const body = await readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      addSignatureInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.signatures.addSignature(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientId/admin/menu/signatures/:productId
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" | "SIGNATURE_NOT_FOUND" }
   */
  static async removeSignature(
    c: SignatureProductIdContext
  ): Promise<Response> {
    const params = Validation.parse(
      productIdParamSchema,
      { productId: c.req.param("productId") },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const result = await MenuService.signatures.removeSignature(
      c.req.param("clientId"),
      params.value.productId
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/signatures/reorder
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async reorderSignatures(c: ClientContext): Promise<Response> {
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

    const result = await MenuService.signatures.reorderSignatures(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }
}
