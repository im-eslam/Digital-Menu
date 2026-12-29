import { Hono, type Context } from "hono";
import { handleResult, readJsonBody } from "../../../common/http.ts";
import { Result } from "../../../common/returns.ts";
import { parseInput } from "../../../common/validation.ts";
import { limitBody } from "../../../middleware/body-limit.ts";
import { USER_PERMISSIONS } from "../../../models/users.ts";
import { AuthController } from "../../auth/controller.ts";
import {
  MAX_IMAGE_UPLOAD_BYTES,
  deleteIdsInputSchema,
  idParamSchema,
  imageUploadInputSchema,
} from "../dtos/write/_lib.ts";
import {
  createManyMenuProductsInputSchema,
  createMenuProductInputSchema,
  listMenuProductsQuerySchema,
  reorderMenuProductsInputSchema,
  updateManyMenuProductsInputSchema,
  updateMenuProductInputSchema,
} from "../dtos/write/products.ts";
import {
  MENU_PRODUCT_FIELD_ERROR_MAP,
  MenuProductFieldErrors,
} from "../errors/products.ts";
import { MenuProductService } from "../services/products.ts";
import { MenuConfigController, type MenuConfigContextEnv } from "./config.ts";

type AdminMenuProductContext = Context<MenuConfigContextEnv>;
type AdminMenuProductItemContext = Context<
  MenuConfigContextEnv,
  "/:clientPath/admin/menu/products/:id"
>;
type AdminMenuProductImageContext = Context<
  MenuConfigContextEnv,
  "/:clientPath/admin/menu/products/:id/image"
>;

const IMAGE_UPLOAD_BODY_LIMIT = MAX_IMAGE_UPLOAD_BYTES + 64 * 1024;

export class MenuProductController {
  static routes(): Hono<MenuConfigContextEnv> {
    const router = new Hono<MenuConfigContextEnv>();

    /**
     * @name GET /api/:clientPath/admin/menu/products
     * @returns {Response} 200 - MenuProductDto[]
     * @returns {Response} 400 - { errorCode: "CATEGORY_ID_INVALID" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/products",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuProductController.list
    );

    /**
     * @name GET /api/:clientPath/admin/menu/products/:id
     * @returns {Response} 200 - MenuProductDto
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/products/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuProductController.getById
    );

    /**
     * @name POST /api/:clientPath/admin/menu/products
     * @returns {Response} 200 - MenuProductDto
     * @returns {Response} 400 - { errorCode: "CATEGORY_ID_INVALID" | "NAME_EN_REQUIRED" | "NAME_EN_TOO_SHORT" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_SHORT" | "NAME_AR_TOO_LONG" | "DESCRIPTION_EN_INVALID" | "DESCRIPTION_EN_TOO_LONG" | "DESCRIPTION_AR_INVALID" | "DESCRIPTION_AR_TOO_LONG" | "IS_AVAILABLE_INVALID" | "BADGE_INVALID" | "PRICES_INVALID" | "ADDONS_INVALID" | "RELATED_INVALID" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "CATEGORY_NOT_FOUND" | "ADDON_NOT_FOUND" | "RELATED_PRODUCT_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/products",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuProductController.create
    );

    /**
     * @name POST /api/:clientPath/admin/menu/products/bulk
     * @returns {Response} 200 - MenuProductDto[]
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "CATEGORY_NOT_FOUND" | "ADDON_NOT_FOUND" | "RELATED_PRODUCT_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/products/bulk",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuProductController.createMany
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/products/bulk
     * @returns {Response} 200 - MenuProductDto[]
     * @returns {Response} 400 - { errorCode: "CANNOT_RELATE_SELF" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" | "CATEGORY_NOT_FOUND" | "PRICE_NOT_FOUND" | "ADDON_NOT_FOUND" | "RELATED_PRODUCT_NOT_FOUND" }
     */
    router.patch(
      "/:clientPath/admin/menu/products/bulk",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuProductController.updateMany
    );

    /**
     * @name POST /api/:clientPath/admin/menu/products/delete
     * @returns {Response} 200 - { deleted: number }
     * @returns {Response} 400 - { errorCode: "NO_IDS_PROVIDED" | "TOO_MANY_IDS" | "INVALID_IDS" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/products/delete",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuProductController.deleteMany
    );

    /**
     * @name POST /api/:clientPath/admin/menu/products/reorder
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "CATEGORY_ID_INVALID" | "INVALID_IDS" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "CATEGORY_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/products/reorder",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuProductController.reorder
    );

    /**
     * @name POST /api/:clientPath/admin/menu/products/:id/image
     * @returns {Response} 200 - MenuProductDto
     * @returns {Response} 400 - { errorCode: "IMAGE_REQUIRED" | "IMAGE_INVALID_TYPE" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     * @returns {Response} 413 - { errorCode: "GLOBAL_PAYLOAD_TOO_LARGE" }
     */
    router.post(
      "/:clientPath/admin/menu/products/:id/image",
      limitBody(IMAGE_UPLOAD_BODY_LIMIT),
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuProductController.uploadImage
    );

    /**
     * @name DELETE /api/:clientPath/admin/menu/products/:id/image
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     */
    router.delete(
      "/:clientPath/admin/menu/products/:id/image",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuProductController.deleteImage
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/products/:id
     * @returns {Response} 200 - MenuProductDto
     * @returns {Response} 400 - { errorCode: "CATEGORY_ID_INVALID" | "NAME_EN_REQUIRED" | "NAME_EN_TOO_SHORT" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_SHORT" | "NAME_AR_TOO_LONG" | "DESCRIPTION_EN_INVALID" | "DESCRIPTION_EN_TOO_LONG" | "DESCRIPTION_AR_INVALID" | "DESCRIPTION_AR_TOO_LONG" | "IS_AVAILABLE_INVALID" | "BADGE_INVALID" | "PRICES_INVALID" | "ADDONS_INVALID" | "RELATED_INVALID" | "CANNOT_RELATE_SELF" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" | "CATEGORY_NOT_FOUND" | "PRICE_NOT_FOUND" | "ADDON_NOT_FOUND" | "RELATED_PRODUCT_NOT_FOUND" }
     */
    router.patch(
      "/:clientPath/admin/menu/products/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuProductController.update
    );

    /**
     * @name DELETE /api/:clientPath/admin/menu/products/:id
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "PRODUCT_NOT_FOUND" }
     */
    router.delete(
      "/:clientPath/admin/menu/products/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuProductController.delete
    );

    return router;
  }

  static async list(c: AdminMenuProductContext): Promise<Response> {
    const parsedQuery = parseInput(
      listMenuProductsQuerySchema,
      c.req.query(),
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsedQuery.isSuccess) {
      return handleResult(c, parsedQuery);
    }

    const result = await MenuProductService.list(
      c.get("menuConfig").id,
      parsedQuery.value
    );
    return handleResult(c, result);
  }

  static async getById(c: AdminMenuProductItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const result = await MenuProductService.getById(
      c.get("menuConfig").id,
      parsedId.value.id
    );
    return handleResult(c, result);
  }

  static async create(c: AdminMenuProductContext): Promise<Response> {
    const body = await readJsonBody(c, MenuProductFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      createMenuProductInputSchema,
      body.value,
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuProductService.create(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  static async createMany(c: AdminMenuProductContext): Promise<Response> {
    const body = await readJsonBody(c, MenuProductFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      createManyMenuProductsInputSchema,
      body.value,
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuProductService.createMany(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  static async update(c: AdminMenuProductItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const body = await readJsonBody(c, MenuProductFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsedBody = parseInput(
      updateMenuProductInputSchema,
      body.value,
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsedBody.isSuccess) {
      return handleResult(c, parsedBody);
    }

    const result = await MenuProductService.update(
      c.get("menuConfig").id,
      parsedId.value.id,
      parsedBody.value
    );
    return handleResult(c, result);
  }

  static async updateMany(c: AdminMenuProductContext): Promise<Response> {
    const body = await readJsonBody(c, MenuProductFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      updateManyMenuProductsInputSchema,
      body.value,
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuProductService.updateMany(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  static async delete(c: AdminMenuProductItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const result = await MenuProductService.delete(
      c.get("menuConfig").id,
      parsedId.value.id
    );
    return handleResult(c, result);
  }

  static async deleteMany(c: AdminMenuProductContext): Promise<Response> {
    const body = await readJsonBody(c, MenuProductFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      deleteIdsInputSchema,
      body.value,
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuProductService.deleteMany(
      c.get("menuConfig").id,
      parsed.value.ids
    );
    return handleResult(c, result);
  }

  static async reorder(c: AdminMenuProductContext): Promise<Response> {
    const body = await readJsonBody(c, MenuProductFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      reorderMenuProductsInputSchema,
      body.value,
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuProductService.reorder(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  static async uploadImage(c: AdminMenuProductImageContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const fileResult = await MenuProductController.readImageField(c);
    if (!fileResult.isSuccess) {
      return handleResult(c, fileResult);
    }

    const parsedFile = parseInput(
      imageUploadInputSchema,
      { file: fileResult.value },
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsedFile.isSuccess) {
      return handleResult(c, parsedFile);
    }

    const result = await MenuProductService.uploadImage(
      c.get("menuConfig").id,
      c.get("clientId"),
      parsedId.value.id,
      parsedFile.value.file
    );
    return handleResult(c, result);
  }

  static async deleteImage(c: AdminMenuProductImageContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_PRODUCT_FIELD_ERROR_MAP,
      MenuProductFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const result = await MenuProductService.deleteImage(
      c.get("menuConfig").id,
      parsedId.value.id
    );
    return handleResult(c, result);
  }

  private static async readImageField(c: Context): Promise<Result<unknown>> {
    try {
      const form = await c.req.parseBody();
      const keys = Object.keys(form);
      if (
        keys.some((key) => key !== "file" && key !== "image") ||
        (keys.includes("file") && keys.includes("image"))
      ) {
        return Result.fail(
          MenuProductFieldErrors.InvalidInput,
          "unexpected multipart fields"
        );
      }
      return Result.ok(form["file"] ?? form["image"]);
    } catch (error) {
      return Result.fail(MenuProductFieldErrors.InvalidInput, error);
    }
  }
}
