import { Hono } from "hono";
import { handleResult } from "../../../common/controller.ts";
import { Validation } from "../../../common/validation.ts";
import { AdminController } from "../../admin/controller.ts";
import {
  imageUploadInputSchema,
  updateConfigInputSchema,
} from "../dtos/menu-write-dto.ts";
import { MENU_FIELD_ERROR_MAP, MenuFieldErrors } from "../errors.ts";
import { MenuService } from "../service.ts";
import {
  IMAGE_BODY_LIMIT,
  readImageField,
  readJsonBody,
  type ClientContext,
} from "./helpers.ts";

export class MenuConfigController {
  static routes(): Hono {
    const router = new Hono();

    router.get(
      "/:clientId/admin/menu/config",
      AdminController.requireAdmin,
      MenuConfigController.getConfig
    );
    router.patch(
      "/:clientId/admin/menu/config",
      AdminController.requireAdmin,
      MenuConfigController.updateConfig
    );
    router.post(
      "/:clientId/admin/menu/config/image",
      IMAGE_BODY_LIMIT,
      AdminController.requireAdmin,
      MenuConfigController.uploadConfigImage
    );

    return router;
  }

  /**
   * @name GET /api/:clientId/admin/menu/config
   * @returns {Response} 200 - MenuConfigDto
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async getConfig(c: ClientContext): Promise<Response> {
    const result = await MenuService.config.getConfig(c.req.param("clientId"));
    return handleResult(c, result);
  }

  /**
   * @name PATCH /api/:clientId/admin/menu/config
   * @returns {Response} 200 - MenuConfigDto
   * @returns {Response} 400 - { errorCode: "CURRENCY_REQUIRED" | "CURRENCY_TOO_LONG" | "POPUP_ENABLED_INVALID" | "POPUP_IMAGE_TOO_LONG" | "POPUP_DELAY_INVALID" | "POPUP_IMAGE_REQUIRED" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   */
  static async updateConfig(c: ClientContext): Promise<Response> {
    const body = await readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      updateConfigInputSchema,
      body.value,
      MENU_FIELD_ERROR_MAP,
      MenuFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuService.config.updateConfig(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/menu/config/image
   * @returns {Response} 200 - MenuConfigDto
   * @returns {Response} 400 - { errorCode: "IMAGE_REQUIRED" | "IMAGE_INVALID_TYPE" | "IMAGE_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "MENU_NOT_FOUND" }
   * @returns {Response} 413 - { errorCode: "GLOBAL_PAYLOAD_TOO_LARGE" }
   */
  static async uploadConfigImage(c: ClientContext): Promise<Response> {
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

    const result = await MenuService.config.uploadConfigImage(
      c.req.param("clientId"),
      parsed.value.file
    );
    return handleResult(c, result);
  }
}
