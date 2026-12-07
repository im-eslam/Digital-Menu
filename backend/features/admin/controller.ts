import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { handleResult } from "../../common/controller.ts";
import { fail, ok, type Result } from "../../common/results.ts";
import { Validation } from "../../common/validation.ts";
import { rateLimit } from "../../middleware/limiter.ts";
import {
  loginInputSchema,
  updateAdminInputSchema,
} from "./dtos/admin-write-dto.ts";
import { ADMIN_FIELD_ERROR_MAP, AdminFieldErrors } from "./errors.ts";
import { AdminService, type AdminRow } from "./service.ts";

type AdminContextEnv = {
  Variables: {
    admin: AdminRow;
  };
};

type AdminContext = Context<AdminContextEnv, "/:clientId/*">;

const LOGIN_RATE_LIMIT = { windowMs: 15 * 60 * 1000, limit: 10 };

/**
 * @module AdminController
 * @returns {Response} 404 - { errorCode: "GLOBAL_NOT_FOUND" }
 * @returns {Response} 413 - { errorCode: "GLOBAL_PAYLOAD_TOO_LARGE" }
 * @returns {Response} 500 - { errorCode: "GLOBAL_SERVER_ERROR" }
 */
export class AdminController {
  static routes(): Hono<AdminContextEnv> {
    const router = new Hono<AdminContextEnv>();
    router.post(
      "/:clientId/admin/login",
      rateLimit(LOGIN_RATE_LIMIT),
      AdminController.login
    );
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

  static readonly requireAdmin = createMiddleware<
    AdminContextEnv,
    "/:clientId/*"
  >(async (c, next) => {
    const result = await AdminService.authenticate(
      c.req.header("Authorization"),
      c.req.param("clientId")
    );
    if (!result.isSuccess) {
      return handleResult(c, result);
    }

    c.set("admin", result.value);
    await next();
  });

  /**
   * @name POST /api/:clientId/admin/login
   * @returns {Response} 200 - AdminLoginResponse
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "INVALID_CREDENTIALS" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 429 - { errorCode: "GLOBAL_TOO_MANY_REQUESTS" }
   */
  static async login(c: AdminContext): Promise<Response> {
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

    const result = await AdminService.login(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/logout
   * @returns {Response} 204 - No Content
   */
  static logout(c: AdminContext): Response {
    return handleResult(c, ok());
  }

  /**
   * @name GET /api/:clientId/admin/me
   * @returns {Response} 200 - AdminProfile
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static getProfile(c: AdminContext): Response {
    return handleResult(c, AdminService.getProfile(c.get("admin")));
  }

  /**
   * @name PATCH /api/:clientId/admin/me
   * @returns {Response} 200 - AdminProfile
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "CURRENT_PASSWORD_REQUIRED" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "LANGUAGE_INVALID" | "INVALID_INPUT" | "PASSWORD_SAME_AS_USERNAME" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" | "INVALID_CURRENT_PASSWORD" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 409 - { errorCode: "USERNAME_TAKEN" }
   */
  static async updateProfile(c: AdminContext): Promise<Response> {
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
