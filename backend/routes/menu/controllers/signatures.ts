import { Hono, type Context } from "hono";
import { handleResult, readJsonBody } from "../../../common/http.ts";
import { parseInput } from "../../../common/validation.ts";
import { USER_PERMISSIONS } from "../../../models/users.ts";
import { AuthController, type AuthContextEnv } from "../../auth/controller.ts";
import {
  addManyMenuSignaturesInputSchema,
  addMenuSignatureInputSchema,
  deleteMenuSignaturesInputSchema,
  reorderMenuSignaturesInputSchema,
  signatureProductParamSchema,
} from "../dtos/write/signatures.ts";
import {
  MENU_SIGNATURE_FIELD_ERROR_MAP,
  MenuSignatureFieldErrors,
} from "../errors/signatures.ts";
import { MenuSignatureService } from "../services/signatures.ts";

type AdminMenuSignatureContext = Context<AuthContextEnv, "/:clientPath/*">;
type AdminMenuSignatureItemContext = Context<
  AuthContextEnv,
  "/:clientPath/admin/menu/signatures/:productId"
>;

export class MenuSignatureController {
  static routes(): Hono<AuthContextEnv> {
    const router = new Hono<AuthContextEnv>();

    /**
     * @name GET /api/:clientPath/admin/menu/signatures
     * @returns {Response} 200 - MenuSignatureDto[]
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/signatures",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuSignatureController.list
    );

    /**
     * @name POST /api/:clientPath/admin/menu/signatures
     * @returns {Response} 200 - MenuSignatureDto
     * @returns {Response} 400 - { errorCode: "PRODUCT_ID_INVALID" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     * @returns {Response} 409 - { errorCode: "SIGNATURE_ALREADY_EXISTS" }
     */
    router.post(
      "/:clientPath/admin/menu/signatures",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuSignatureController.create
    );

    /**
     * @name POST /api/:clientPath/admin/menu/signatures/bulk
     * @returns {Response} 200 - MenuSignatureDto[]
     * @returns {Response} 400 - { errorCode: "NO_IDS_PROVIDED" | "TOO_MANY_IDS" | "INVALID_IDS" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     * @returns {Response} 409 - { errorCode: "SIGNATURE_ALREADY_EXISTS" }
     */
    router.post(
      "/:clientPath/admin/menu/signatures/bulk",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuSignatureController.createMany
    );

    /**
     * @name POST /api/:clientPath/admin/menu/signatures/delete
     * @returns {Response} 200 - { deleted: number }
     * @returns {Response} 400 - { errorCode: "NO_IDS_PROVIDED" | "TOO_MANY_IDS" | "INVALID_IDS" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/signatures/delete",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuSignatureController.deleteMany
    );

    /**
     * @name POST /api/:clientPath/admin/menu/signatures/reorder
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "INVALID_IDS" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/signatures/reorder",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuSignatureController.reorder
    );

    /**
     * @name DELETE /api/:clientPath/admin/menu/signatures/:productId
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "SIGNATURE_NOT_FOUND" }
     */
    router.delete(
      "/:clientPath/admin/menu/signatures/:productId",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuSignatureController.delete
    );

    return router;
  }

  static async list(c: AdminMenuSignatureContext): Promise<Response> {
    const result = await MenuSignatureService.list(c.get("clientId"));
    return handleResult(c, result);
  }

  static async create(c: AdminMenuSignatureContext): Promise<Response> {
    const body = await readJsonBody(c, MenuSignatureFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      addMenuSignatureInputSchema,
      body.value,
      MENU_SIGNATURE_FIELD_ERROR_MAP,
      MenuSignatureFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuSignatureService.create(
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  static async createMany(c: AdminMenuSignatureContext): Promise<Response> {
    const body = await readJsonBody(c, MenuSignatureFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      addManyMenuSignaturesInputSchema,
      body.value,
      MENU_SIGNATURE_FIELD_ERROR_MAP,
      MenuSignatureFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuSignatureService.createMany(
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  static async delete(c: AdminMenuSignatureItemContext): Promise<Response> {
    const parsedId = parseInput(
      signatureProductParamSchema,
      { productId: c.req.param("productId") },
      {},
      MenuSignatureFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const result = await MenuSignatureService.delete(
      c.get("clientId"),
      parsedId.value.productId
    );
    return handleResult(c, result);
  }

  static async deleteMany(c: AdminMenuSignatureContext): Promise<Response> {
    const body = await readJsonBody(c, MenuSignatureFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      deleteMenuSignaturesInputSchema,
      body.value,
      MENU_SIGNATURE_FIELD_ERROR_MAP,
      MenuSignatureFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuSignatureService.deleteMany(
      c.get("clientId"),
      parsed.value.productIds
    );
    return handleResult(c, result);
  }

  static async reorder(c: AdminMenuSignatureContext): Promise<Response> {
    const body = await readJsonBody(c, MenuSignatureFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      reorderMenuSignaturesInputSchema,
      body.value,
      MENU_SIGNATURE_FIELD_ERROR_MAP,
      MenuSignatureFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuSignatureService.reorder(
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }
}
