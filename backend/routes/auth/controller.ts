import { Hono, type Context, type Env, type MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { handleResult, readJsonBody } from "../../common/http.ts";
import { Result } from "../../common/returns.ts";
import { parseInput } from "../../common/validation.ts";
import { rateLimit } from "../../middleware/rate-limiter.ts";
import type { User } from "../../repositories/users.ts";
import { UserFieldErrors } from "../users/errors.ts";
import { loginInputSchema } from "./dtos/auth-write-dto.ts";
import { AUTH_FIELD_ERROR_MAP } from "./errors.ts";
import { AuthService } from "./service.ts";

export type AuthUserContextEnv = {
  Variables: {
    user: User;
  };
};

export type AuthContextEnv = {
  Variables: AuthUserContextEnv["Variables"] & {
    clientId: string;
  };
};

type PublicAuthContext = Context<Env, "/:clientPath/*">;

export class AuthController {
  static routes(): Hono {
    const router = new Hono();

    /**
     * @name POST /api/:clientPath/admin/login
     * @returns {Response} 200 - UserLoginResponse
     * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "INVALID_CREDENTIALS" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
     * @returns {Response} 429 - { errorCode: "GLOBAL_TOO_MANY_REQUESTS" }
     */
    router.post(
      "/:clientPath/admin/login",
      rateLimit({ windowMs: 15 * 60 * 1000, limit: 10 }),
      AuthController.login
    );

    /**
     * @name POST /api/:clientPath/admin/logout
     * @returns {Response} 204 - No Content
     */
    router.post("/:clientPath/admin/logout", AuthController.logout);

    return router;
  }

  /**
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   */
  static readonly requireAuth = createMiddleware<AuthContextEnv>(
    async (c, next) => {
      const result = await AuthService.authenticate(
        c.req.header("Authorization"),
        c.req.param("clientPath") ?? ""
      );
      if (!result.isSuccess) {
        return handleResult(c, result);
      }

      c.set("user", result.value.user);
      c.set("clientId", result.value.clientId);
      await next();
    }
  );

  /**
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static readonly requireUser = createMiddleware<AuthUserContextEnv>(
    async (c, next) => {
      const result = await AuthService.authenticate(
        c.req.header("Authorization"),
        c.req.param("clientPath") ?? "",
        { requireClient: false }
      );
      if (!result.isSuccess) {
        return handleResult(c, result);
      }

      c.set("user", result.value.user);
      await next();
    }
  );

  /**
   * @returns {Response} 403 - { errorCode: "INSUFFICIENT_PERMISSIONS" }
   */
  static requirePermission(flag: number): MiddlewareHandler<AuthContextEnv> {
    return createMiddleware<AuthContextEnv>(async (c, next) => {
      const result = AuthService.authorizePermission(c.get("user"), flag);
      if (!result.isSuccess) {
        return handleResult(c, result);
      }

      await next();
    });
  }

  static async login(c: PublicAuthContext): Promise<Response> {
    const body = await readJsonBody(c, UserFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      loginInputSchema,
      body.value,
      AUTH_FIELD_ERROR_MAP,
      UserFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await AuthService.login(
      c.req.param("clientPath"),
      parsed.value
    );
    return handleResult(c, result);
  }

  static logout(c: PublicAuthContext): Response {
    return handleResult(c, Result.ok());
  }
}
