import { Hono, type Context } from "hono";
import { handleResult, readJsonBody } from "../../../common/http.ts";
import { parseInput } from "../../../common/validation.ts";
import { USER_PERMISSIONS } from "../../../models/users.ts";
import { AuthController } from "../../auth/controller.ts";
import {
  createManyMenuCategoriesInputSchema,
  createMenuCategoryInputSchema,
  reorderMenuCategoriesInputSchema,
  updateManyMenuCategoriesInputSchema,
  updateMenuCategoryInputSchema,
} from "../dtos/write/categories.ts";
import { deleteIdsInputSchema, idParamSchema } from "../dtos/write/_lib.ts";
import {
  MENU_CATEGORY_FIELD_ERROR_MAP,
  MenuCategoryFieldErrors,
} from "../errors/categories.ts";
import { MenuCategoryService } from "../services/categories.ts";
import { MenuConfigController, type MenuConfigContextEnv } from "./config.ts";

type AdminMenuCategoryContext = Context<MenuConfigContextEnv>;
type AdminMenuCategoryItemContext = Context<
  MenuConfigContextEnv,
  "/:clientPath/admin/menu/categories/:id"
>;

export class MenuCategoryController {
  static routes(): Hono<MenuConfigContextEnv> {
    const router = new Hono<MenuConfigContextEnv>();

    /**
     * @name GET /api/:clientPath/admin/menu/categories
     * @returns {Response} 200 - MenuCategoryDto[]
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/categories",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuCategoryController.list
    );

    /**
     * @name GET /api/:clientPath/admin/menu/categories/:id
     * @returns {Response} 200 - MenuCategoryDto
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "CATEGORY_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/categories/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuCategoryController.getById
    );

    /**
     * @name POST /api/:clientPath/admin/menu/categories
     * @returns {Response} 200 - MenuCategoryDto
     * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_SHORT" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_SHORT" | "NAME_AR_TOO_LONG" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     * @returns {Response} 409 - { errorCode: "CATEGORY_NAME_TAKEN" }
     */
    router.post(
      "/:clientPath/admin/menu/categories",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuCategoryController.create
    );

    /**
     * @name POST /api/:clientPath/admin/menu/categories/bulk
     * @returns {Response} 200 - MenuCategoryDto[]
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     * @returns {Response} 409 - { errorCode: "CATEGORY_NAME_TAKEN" }
     */
    router.post(
      "/:clientPath/admin/menu/categories/bulk",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuCategoryController.createMany
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/categories/bulk
     * @returns {Response} 200 - MenuCategoryDto[]
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "CATEGORY_NOT_FOUND" }
     * @returns {Response} 409 - { errorCode: "CATEGORY_NAME_TAKEN" }
     */
    router.patch(
      "/:clientPath/admin/menu/categories/bulk",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuCategoryController.updateMany
    );

    /**
     * @name POST /api/:clientPath/admin/menu/categories/delete
     * @returns {Response} 200 - { deleted: number }
     * @returns {Response} 400 - { errorCode: "NO_IDS_PROVIDED" | "TOO_MANY_IDS" | "INVALID_IDS" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/categories/delete",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuCategoryController.deleteMany
    );

    /**
     * @name POST /api/:clientPath/admin/menu/categories/reorder
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "INVALID_IDS" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/menu/categories/reorder",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuCategoryController.reorder
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/categories/:id
     * @returns {Response} 200 - MenuCategoryDto
     * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_SHORT" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_SHORT" | "NAME_AR_TOO_LONG" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "CATEGORY_NOT_FOUND" }
     * @returns {Response} 409 - { errorCode: "CATEGORY_NAME_TAKEN" }
     */
    router.patch(
      "/:clientPath/admin/menu/categories/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuCategoryController.update
    );

    /**
     * @name DELETE /api/:clientPath/admin/menu/categories/:id
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" | "CATEGORY_NOT_FOUND" }
     */
    router.delete(
      "/:clientPath/admin/menu/categories/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuCategoryController.delete
    );

    return router;
  }

  static async list(c: AdminMenuCategoryContext): Promise<Response> {
    const result = await MenuCategoryService.list(c.get("menuConfig").id);
    return handleResult(c, result);
  }

  static async getById(c: AdminMenuCategoryItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_CATEGORY_FIELD_ERROR_MAP,
      MenuCategoryFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const result = await MenuCategoryService.getById(
      c.get("menuConfig").id,
      parsedId.value.id
    );
    return handleResult(c, result);
  }

  static async create(c: AdminMenuCategoryContext): Promise<Response> {
    const body = await readJsonBody(c, MenuCategoryFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      createMenuCategoryInputSchema,
      body.value,
      MENU_CATEGORY_FIELD_ERROR_MAP,
      MenuCategoryFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuCategoryService.create(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  static async createMany(c: AdminMenuCategoryContext): Promise<Response> {
    const body = await readJsonBody(c, MenuCategoryFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      createManyMenuCategoriesInputSchema,
      body.value,
      MENU_CATEGORY_FIELD_ERROR_MAP,
      MenuCategoryFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuCategoryService.createMany(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  static async update(c: AdminMenuCategoryItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_CATEGORY_FIELD_ERROR_MAP,
      MenuCategoryFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const body = await readJsonBody(c, MenuCategoryFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsedBody = parseInput(
      updateMenuCategoryInputSchema,
      body.value,
      MENU_CATEGORY_FIELD_ERROR_MAP,
      MenuCategoryFieldErrors.InvalidInput
    );
    if (!parsedBody.isSuccess) {
      return handleResult(c, parsedBody);
    }

    const result = await MenuCategoryService.update(
      c.get("menuConfig").id,
      parsedId.value.id,
      parsedBody.value
    );
    return handleResult(c, result);
  }

  static async updateMany(c: AdminMenuCategoryContext): Promise<Response> {
    const body = await readJsonBody(c, MenuCategoryFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      updateManyMenuCategoriesInputSchema,
      body.value,
      MENU_CATEGORY_FIELD_ERROR_MAP,
      MenuCategoryFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuCategoryService.updateMany(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  static async delete(c: AdminMenuCategoryItemContext): Promise<Response> {
    const parsedId = parseInput(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_CATEGORY_FIELD_ERROR_MAP,
      MenuCategoryFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const result = await MenuCategoryService.delete(
      c.get("menuConfig").id,
      parsedId.value.id
    );
    return handleResult(c, result);
  }

  static async deleteMany(c: AdminMenuCategoryContext): Promise<Response> {
    const body = await readJsonBody(c, MenuCategoryFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      deleteIdsInputSchema,
      body.value,
      MENU_CATEGORY_FIELD_ERROR_MAP,
      MenuCategoryFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuCategoryService.deleteMany(
      c.get("menuConfig").id,
      parsed.value.ids
    );
    return handleResult(c, result);
  }

  static async reorder(c: AdminMenuCategoryContext): Promise<Response> {
    const body = await readJsonBody(c, MenuCategoryFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      reorderMenuCategoriesInputSchema,
      body.value,
      MENU_CATEGORY_FIELD_ERROR_MAP,
      MenuCategoryFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuCategoryService.reorder(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }
}
