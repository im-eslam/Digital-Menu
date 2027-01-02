import { Hono, type Context } from "hono";
import { handleResult, readJsonBody } from "../../../common/http.ts";
import { Result } from "../../../common/returns.ts";
import { parseInput } from "../../../common/validation.ts";
import { limitBody } from "../../../middleware/body-limit.ts";
import { USER_PERMISSIONS } from "../../../models/users.ts";
import { AuthController } from "../../auth/controller.ts";
import {
  MAX_IMAGE_UPLOAD_BYTES,
  imageUploadInputSchema,
} from "../dtos/write/_lib.ts";
import { updateMenuPopupInputSchema } from "../dtos/write/popup.ts";
import {
  MENU_POPUP_FIELD_ERROR_MAP,
  MenuPopupFieldErrors,
} from "../errors/popup.ts";
import { MenuPopupService } from "../services/popup.ts";
import { MenuConfigController, type MenuConfigContextEnv } from "./config.ts";

type AdminMenuPopupContext = Context<MenuConfigContextEnv>;

const IMAGE_UPLOAD_BODY_LIMIT = MAX_IMAGE_UPLOAD_BYTES + 64 * 1024;

export class MenuPopupController {
  static routes(): Hono<MenuConfigContextEnv> {
    const router = new Hono<MenuConfigContextEnv>();

    /**
     * @name GET /api/:clientPath/admin/menu/popup
     * @returns {Response} 200 - MenuPopupDto | null
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/menu/popup",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPopupController.get
    );

    /**
     * @name PATCH /api/:clientPath/admin/menu/popup
     * @returns {Response} 200 - MenuPopupDto
     * @returns {Response} 400 - { errorCode: "ENABLED_INVALID" | "TARGET_URL_TOO_LONG" | "TARGET_URL_INVALID" | "DELAY_SECONDS_INVALID" | "POPUP_IMAGE_REQUIRED" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.patch(
      "/:clientPath/admin/menu/popup",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPopupController.update
    );

    /**
     * @name DELETE /api/:clientPath/admin/menu/popup
     * @returns {Response} 204 - No Content
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.delete(
      "/:clientPath/admin/menu/popup",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPopupController.delete
    );

    /**
     * @name POST /api/:clientPath/admin/menu/popup/image
     * @returns {Response} 200 - MenuPopupDto
     * @returns {Response} 400 - { errorCode: "IMAGE_REQUIRED" | "IMAGE_INVALID_TYPE" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     * @returns {Response} 413 - { errorCode: "GLOBAL_PAYLOAD_TOO_LARGE" }
     */
    router.post(
      "/:clientPath/admin/menu/popup/image",
      limitBody(IMAGE_UPLOAD_BODY_LIMIT),
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPopupController.uploadImage
    );

    /**
     * @name DELETE /api/:clientPath/admin/menu/popup/image
     * @returns {Response} 204 - No Content
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.delete(
      "/:clientPath/admin/menu/popup/image",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.menu),
      MenuConfigController.requireMenuConfig,
      MenuPopupController.deleteImage
    );

    return router;
  }

  static async get(c: AdminMenuPopupContext): Promise<Response> {
    const result = await MenuPopupService.get(c.get("menuConfig").id);
    return handleResult(c, result);
  }

  static async update(c: AdminMenuPopupContext): Promise<Response> {
    const body = await readJsonBody(c, MenuPopupFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      updateMenuPopupInputSchema,
      body.value,
      MENU_POPUP_FIELD_ERROR_MAP,
      MenuPopupFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await MenuPopupService.update(
      c.get("menuConfig").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  static async delete(c: AdminMenuPopupContext): Promise<Response> {
    const result = await MenuPopupService.delete(c.get("menuConfig").id);
    return handleResult(c, result);
  }

  static async uploadImage(c: AdminMenuPopupContext): Promise<Response> {
    const fileResult = await MenuPopupController.readImageField(c);
    if (!fileResult.isSuccess) {
      return handleResult(c, fileResult);
    }

    const parsedFile = parseInput(
      imageUploadInputSchema,
      { file: fileResult.value },
      MENU_POPUP_FIELD_ERROR_MAP,
      MenuPopupFieldErrors.InvalidInput
    );
    if (!parsedFile.isSuccess) {
      return handleResult(c, parsedFile);
    }

    const result = await MenuPopupService.uploadImage(
      c.get("menuConfig").id,
      c.get("clientId"),
      parsedFile.value.file
    );
    return handleResult(c, result);
  }

  static async deleteImage(c: AdminMenuPopupContext): Promise<Response> {
    const result = await MenuPopupService.deleteImage(c.get("menuConfig").id);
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
          MenuPopupFieldErrors.InvalidInput,
          "unexpected multipart fields"
        );
      }
      return Result.ok(form["file"] ?? form["image"]);
    } catch (error) {
      return Result.fail(MenuPopupFieldErrors.InvalidInput, error);
    }
  }
}
