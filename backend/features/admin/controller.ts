import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { handleResult } from "../../common/controller.ts";
import { fail, ok, type Result } from "../../common/results.ts";
import { Validation } from "../../common/validation.ts";
import {
  loginInputSchema,
  updateAdminInputSchema,
} from "./dtos/admin-write-dto.ts";
import { ADMIN_FIELD_ERROR_MAP, AdminErrors } from "./errors.ts";
import { AdminService } from "./service.ts";

export type AdminEnv = {
  Variables: {
    adminId: number;
    isMaster: boolean;
  };
};

/**
 * @module AdminController
 * @returns {Response} 404 - { errorCode: "NOT_FOUND" }
 * @returns {Response} 500 - { errorCode: "SERVER_ERROR" }
 */
export class AdminController {
  static routes(): Hono<AdminEnv> {
    const router = new Hono<AdminEnv>();
    router.post("/admin/master/login", AdminController.masterLogin);
    router.post("/:clientSlug/admin/login", AdminController.login);
    router.post("/:clientSlug/admin/logout", AdminController.logout);
    router.get(
      "/:clientSlug/admin/me",
      AdminController.requireAdmin,
      AdminController.getProfile
    );
    router.patch(
      "/:clientSlug/admin/me",
      AdminController.requireAdmin,
      AdminController.updateProfile
    );
    return router;
  }

  static readonly requireAdmin = createMiddleware<AdminEnv>(async (c, next) => {
    const result = await AdminService.authenticate(
      c.req.header("Authorization"),
      c.req.param("clientSlug") ?? ""
    );
    if (!result.isSuccess) {
      return handleResult(c, result);
    }

    c.set("adminId", result.value.adminId);
    c.set("isMaster", result.value.isMaster);
    await next();
  });

  /**
   * @name POST /api/admin/master/login
   * @returns {Response} 200 - AdminLoginResponse
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "INVALID_CREDENTIALS" }
   */
  static async masterLogin(c: Context<AdminEnv>): Promise<Response> {
    const body = await AdminController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      loginInputSchema,
      body.value,
      ADMIN_FIELD_ERROR_MAP,
      AdminErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await AdminService.masterLogin(parsed.value);
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientSlug/admin/login
   * @returns {Response} 200 - AdminLoginResponse
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "INVALID_CREDENTIALS" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async login(c: Context<AdminEnv>): Promise<Response> {
    const body = await AdminController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      loginInputSchema,
      body.value,
      ADMIN_FIELD_ERROR_MAP,
      AdminErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await AdminService.login(
      c.req.param("clientSlug") ?? "",
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientSlug/admin/logout
   * @returns {Response} 204 - No Content
   */
  static logout(c: Context<AdminEnv>): Response {
    return handleResult(c, ok());
  }

  /**
   * @name GET /api/:clientSlug/admin/me
   * @returns {Response} 200 - AdminProfile
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async getProfile(c: Context<AdminEnv>): Promise<Response> {
    const scope = c.get("isMaster") ? null : (c.req.param("clientSlug") ?? "");
    const result = await AdminService.getProfile(scope, c.get("adminId"));
    return handleResult(c, result);
  }

  /**
   * @name PATCH /api/:clientSlug/admin/me
   * @returns {Response} 200 - AdminProfile
   * @returns {Response} 400 - { errorCode: "CURRENT_PASSWORD_REQUIRED" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "LANGUAGE_INVALID" | "INVALID_INPUT" | "PASSWORD_SAME_AS_USERNAME" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" | "INVALID_CURRENT_PASSWORD" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async updateProfile(c: Context<AdminEnv>): Promise<Response> {
    const body = await AdminController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      updateAdminInputSchema,
      body.value,
      ADMIN_FIELD_ERROR_MAP,
      AdminErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const scope = c.get("isMaster") ? null : (c.req.param("clientSlug") ?? "");
    const result = await AdminService.updateProfile(
      scope,
      c.get("adminId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  private static async readJsonBody(c: Context): Promise<Result<unknown>> {
    try {
      const body: unknown = await c.req.json();
      return ok(body);
    } catch (err) {
      return fail(AdminErrors.InvalidInput, err);
    }
  }
}
