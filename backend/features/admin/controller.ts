import { Hono, type Context, type MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { handleResult, readJsonBody } from "../../common/controller.ts";
import { ok } from "../../common/result.ts";
import { parseInput } from "../../common/validation.ts";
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

type AdminContext = Context<AdminContextEnv, "/:clientPath/*">;

export class AdminController {
  static routes(loginLimiter: MiddlewareHandler): Hono<AdminContextEnv> {
    const router = new Hono<AdminContextEnv>();
    router.post(
      "/:clientPath/admin/login",
      loginLimiter,
      AdminController.login
    );
    router.post("/:clientPath/admin/logout", AdminController.logout);
    router.get(
      "/:clientPath/admin/me",
      AdminController.requireAdmin,
      AdminController.getProfile
    );
    router.patch(
      "/:clientPath/admin/me",
      AdminController.requireAdmin,
      AdminController.updateProfile
    );
    return router;
  }

  static readonly requireAdmin = createMiddleware<AdminContextEnv>(
    async (c, next) => {
      const result = await AdminService.authenticate(
        c.req.header("Authorization"),
        c.req.param("clientPath") ?? ""
      );
      if (!result.isSuccess) {
        return handleResult(c, result);
      }

      c.set("admin", result.value);
      await next();
    }
  );

  /**
   * @returns {Response} 403 - { errorCode: "INSUFFICIENT_PERMISSIONS" }
   */
  static requirePermission(flag: number): MiddlewareHandler<AdminContextEnv> {
    return createMiddleware<AdminContextEnv>(async (c, next) => {
      const result = AdminService.authorizePermission(c.get("admin"), flag);
      if (!result.isSuccess) {
        return handleResult(c, result);
      }

      await next();
    });
  }

  /**
   * @name POST /api/:clientPath/admin/login
   * @returns {Response} 200 - AdminLoginResponse
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "INVALID_CREDENTIALS" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 429 - { errorCode: "GLOBAL_TOO_MANY_REQUESTS" }
   */
  static async login(c: AdminContext): Promise<Response> {
    const body = await readJsonBody(c, AdminFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      loginInputSchema,
      body.value,
      ADMIN_FIELD_ERROR_MAP,
      AdminFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await AdminService.login(
      c.req.param("clientPath"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientPath/admin/logout
   * @returns {Response} 204 - No Content
   */
  static logout(c: AdminContext): Response {
    return handleResult(c, ok());
  }

  /**
   * @name GET /api/:clientPath/admin/me
   * @returns {Response} 200 - AdminProfile
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static getProfile(c: AdminContext): Response {
    return handleResult(c, AdminService.getProfile(c.get("admin")));
  }

  /**
   * @name PATCH /api/:clientPath/admin/me
   * @returns {Response} 200 - AdminProfile
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "CURRENT_PASSWORD_REQUIRED" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "LANGUAGE_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" | "INVALID_CURRENT_PASSWORD" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async updateProfile(c: AdminContext): Promise<Response> {
    const body = await readJsonBody(c, AdminFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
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
}
