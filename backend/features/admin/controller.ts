import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { handleResult } from "../../common/controller.ts";
import { fail, ok, type Result } from "../../common/results.ts";
import { Validation } from "../../common/validation.ts";
import {
  loginInputSchema,
  updateAdminInputSchema,
} from "./dtos/admin-write-dto.ts";
import {
  ADMIN_FIELD_ERROR_MAP,
  AdminErrors,
  AdminFieldErrors,
} from "./errors.ts";
import { AdminService, type AdminRow } from "./service.ts";

type AdminContextEnv = {
  Variables: {
    admin: AdminRow;
  };
};

/**
 * @module AdminController
 * @returns {Response} 404 - { errorCode: "NOT_FOUND" }
 * @returns {Response} 500 - { errorCode: "SERVER_ERROR" }
 */
export class AdminController {
  static routes(): Hono<AdminContextEnv> {
    const router = new Hono<AdminContextEnv>();
    router.post("/:clientId/admin/login", AdminController.login);
    router.post("/:clientId/admin/logout", AdminController.logout);
    router.get(
      "/:clientId/admin/me",
      AdminController.requireAdmin,
      AdminController.getProfile
    );
    router.patch(
      "/:clientId/admin/me",
      AdminController.requireAdmin,
      AdminController.updateProfile
    );
    return router;
  }

  static readonly requireAdmin = createMiddleware<AdminContextEnv>(
    async (c, next) => {
      const clientId = c.req.param("clientId");
      if (!clientId) {
        return handleResult(
          c,
          fail(AdminErrors.Unauthorized, "missing clientId route parameter")
        );
      }

      const result = await AdminService.authenticate(
        c.req.header("Authorization"),
        clientId
      );
      if (!result.isSuccess) {
        return handleResult(c, result);
      }

      c.set("admin", result.value);
      await next();
    }
  );

  /**
   * @name POST /api/:clientId/admin/login
   * @returns {Response} 200 - AdminLoginResponse
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "INVALID_CREDENTIALS" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   */
  static async login(c: Context<AdminContextEnv>): Promise<Response> {
    const clientId = c.req.param("clientId");
    if (!clientId) {
      return handleResult(
        c,
        fail(AdminFieldErrors.InvalidInput, "missing clientId route parameter")
      );
    }

    const body = await AdminController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      loginInputSchema,
      body.value,
      ADMIN_FIELD_ERROR_MAP,
      AdminFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await AdminService.login(clientId, parsed.value);
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/logout
   * @returns {Response} 204 - No Content
   */
  static logout(c: Context<AdminContextEnv>): Response {
    return handleResult(c, ok());
  }

  /**
   * @name GET /api/:clientId/admin/me
   * @returns {Response} 200 - AdminProfile
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   */
  static getProfile(c: Context<AdminContextEnv>): Response {
    const result = AdminService.getProfile(c.get("admin"));
    return handleResult(c, result);
  }

  /**
   * @name PATCH /api/:clientId/admin/me
   * @returns {Response} 200 - AdminProfile
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "CURRENT_PASSWORD_REQUIRED" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "LANGUAGE_INVALID" | "INVALID_INPUT" | "PASSWORD_SAME_AS_USERNAME" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" | "INVALID_CURRENT_PASSWORD" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   * @returns {Response} 409 - { errorCode: "USERNAME_TAKEN" }
   */
  static async updateProfile(c: Context<AdminContextEnv>): Promise<Response> {
    const body = await AdminController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      updateAdminInputSchema,
      body.value,
      ADMIN_FIELD_ERROR_MAP,
      AdminFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await AdminService.updateProfile(
      c.get("admin"),
      parsed.value
    );
    return handleResult(c, result);
  }

  private static async readJsonBody(c: Context): Promise<Result<unknown>> {
    try {
      const body: unknown = await c.req.json();
      return ok(body);
    } catch (err) {
      return fail(AdminFieldErrors.InvalidInput, err);
    }
  }
}
