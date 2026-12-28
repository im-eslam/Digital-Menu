import { Hono, type Context, type Env, type MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { handleResult, readJsonBody } from "../../common/http.ts";
import { parseInput } from "../../common/validation.ts";
import { rateLimit } from "../../middleware/rate-limiter.ts";
import type { User } from "../../models/users.ts";
import { loginInputSchema } from "./dtos/auth-write-dto.ts";
import { AUTH_FIELD_ERROR_MAP, AuthFieldErrors } from "./errors.ts";
import { AuthService } from "./service.ts";

export type AuthContext = {
  user: User;
  clientId: string;
};

export type AuthUserContextEnv = {
  Variables: Pick<AuthContext, "user">;
};

export type AuthContextEnv = {
  Variables: AuthContext;
};

type PublicAuthContext = Context<Env, "/:clientPath/*">;

export class AuthController {
  static routes(): Hono {
    const router = new Hono();

    /**
     * @name POST /api/:clientPath/admin/login
     * @returns {Response} 200 - UserLoginResponse
     * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "PASSWORD_REQUIRED" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "INVALID_CREDENTIALS" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
     * @returns {Response} 429 - { errorCode: "GLOBAL_TOO_MANY_REQUESTS" }
     */
    router.post(
      "/:clientPath/admin/login",
      rateLimit({ windowMs: 15 * 60 * 1000, limit: 10 }),
      AuthController.login
    );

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
      const result = await AuthService.authenticateUser(
        c.req.header("Authorization"),
        c.req.param("clientPath") ?? ""
      );
      if (!result.isSuccess) {
        return handleResult(c, result);
      }

      c.set("user", result.value);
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
    const body = await readJsonBody(c, AuthFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      loginInputSchema,
      body.value,
      AUTH_FIELD_ERROR_MAP,
      AuthFieldErrors.InvalidInput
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
}
