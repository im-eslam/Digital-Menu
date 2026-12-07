import { Hono, type Context, type Env } from "hono";
import { handleResult } from "../../../common/controller.ts";
import { Validation } from "../../../common/validation.ts";
import { AdminController } from "../../admin/controller.ts";
import {
  createCategoryInputSchema,
  idParamSchema,
  reorderIdsInputSchema,
  updateCategoryInputSchema,
} from "../dtos/menu-write-dto.ts";
import { MENU_FIELD_ERROR_MAP, MenuFieldErrors } from "../errors.ts";
import { MenuService } from "../service.ts";
import { readJsonBody, type ClientContext } from "./helpers.ts";

type CategoryIdContext = Context<Env, "/:clientId/admin/menu/categories/:id">;

export class MenuCategoryController {
  static routes(): Hono {
    const router = new Hono();

    router.get(
      "/:clientId/admin/menu/categories",
      AdminController.requireAdmin,
      MenuCategoryController.listCategories
    );
    router.post(
      "/:clientId/admin/menu/categories",
      AdminController.requireAdmin,
      MenuCategoryController.createCategory
    );
    router.post(
      "/:clientId/admin/menu/categories/reorder",
      AdminController.requireAdmin,
      MenuCategoryController.reorderCategories
    );
    router.patch(
      "/:clientId/admin/menu/categories/:id",
      AdminController.requireAdmin,
      MenuCategoryController.updateCategory
    );
    router.delete(
      "/:clientId/admin/menu/categories/:id",
      AdminController.requireAdmin,
      MenuCategoryController.deleteCategory
    );

    return router;
  }

  /**
   * @name GET /api/:clientId/admin/menu/categories
   * @returns {Response} 200 - MenuCategoryDto[]
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async listCategories(c: ClientContext): Promise<Response> {
    const result = await MenuService.categories.listCategories(
      c.req.param("clientId")
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/categories
   * @returns {Response} 200 - MenuCategoryDto
   * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async createCategory(c: ClientContext): Promise<Response> {
    const body = await readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      createCategoryInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.categories.createCategory(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name PATCH /api/:clientId/admin/menu/categories/:id
   * @returns {Response} 200 - MenuCategoryDto
   * @returns {Response} 400 - { errorCode: "NAME_EN_REQUIRED" | "NAME_EN_TOO_LONG" | "NAME_AR_REQUIRED" | "NAME_AR_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CATEGORY_NOT_FOUND" }
   */
  static async updateCategory(c: CategoryIdContext): Promise<Response> {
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
      updateCategoryInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.categories.updateCategory(
      c.req.param("clientId"),
      params.value.id,
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientId/admin/menu/categories/:id
   * @returns {Response} 200 - { deleted: number, productCount: number }
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CATEGORY_NOT_FOUND" }
   */
  static async deleteCategory(c: CategoryIdContext): Promise<Response> {
    const params = Validation.parse(
      idParamSchema,
      { id: c.req.param("id") },
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!params.isSuccess) {
      return handleResult(c, params);
    }

    const result = await MenuService.categories.deleteCategory(
      c.req.param("clientId"),
      params.value.id
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/categories/reorder
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async reorderCategories(c: ClientContext): Promise<Response> {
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

    const result = await MenuService.categories.reorderCategories(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }
}
