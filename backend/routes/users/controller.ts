import { Hono, type Context, type MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { handleResult, readJsonBody } from "../../common/http.ts";
import { Result } from "../../common/returns.ts";
import { parseInput } from "../../common/validation.ts";
import { rateLimit } from "../../middlewere/rate-limiter.ts";
import { USER_PERMISSIONS } from "../../models/users.ts";
import type { User } from "../../repositories/users.ts";
import {
  createUserInputSchema,
  loginInputSchema,
  updateUserInputSchema,
  userIdParamSchema,
} from "./dtos/user-write-dto.ts";
import { USER_FIELD_ERROR_MAP, UserFieldErrors } from "./errors.ts";
import { UserService } from "./service.ts";

type UserContextEnv = {
  Variables: {
    user: User;
  };
};

type ManagedUserContextEnv = {
  Variables: UserContextEnv["Variables"] & {
    clientId: string;
  };
};

type UserContext = Context<UserContextEnv, "/:clientPath/*">;
type ManagedUserContext = Context<ManagedUserContextEnv, "/:clientPath/*">;
type ManagedUserItemContext = Context<
  ManagedUserContextEnv,
  "/:clientPath/admin/users/:id"
>;

export class UsersController {
  static routes(): Hono<ManagedUserContextEnv> {
    const router = new Hono<ManagedUserContextEnv>();
    router.post(
      "/:clientPath/admin/login",
      rateLimit({ windowMs: 15 * 60 * 1000, limit: 10 }),
      UsersController.login
    );
    router.post("/:clientPath/admin/logout", UsersController.logout);
    router.get(
      "/:clientPath/admin/me",
      UsersController.requireAuth,
      UsersController.getProfile
    );
    router.patch(
      "/:clientPath/admin/me",
      UsersController.requireAuth,
      UsersController.updateProfile
    );
    router.get(
      "/:clientPath/admin/users",
      UsersController.requireAuth,
      UsersController.requirePermission(USER_PERMISSIONS.manageUsers),
      UsersController.requireTargetClient,
      UsersController.listUsers
    );
    router.get(
      "/:clientPath/admin/users/:id",
      UsersController.requireAuth,
      UsersController.requirePermission(USER_PERMISSIONS.manageUsers),
      UsersController.requireTargetClient,
      UsersController.getUserById
    );
    router.post(
      "/:clientPath/admin/users",
      UsersController.requireAuth,
      UsersController.requirePermission(USER_PERMISSIONS.manageUsers),
      UsersController.requireTargetClient,
      UsersController.createUser
    );
    router.patch(
      "/:clientPath/admin/users/:id",
      UsersController.requireAuth,
      UsersController.requirePermission(USER_PERMISSIONS.manageUsers),
      UsersController.requireTargetClient,
      UsersController.updateUser
    );
    router.delete(
      "/:clientPath/admin/users/:id",
      UsersController.requireAuth,
      UsersController.requirePermission(USER_PERMISSIONS.manageUsers),
      UsersController.requireTargetClient,
      UsersController.deleteUser
    );
    return router;
  }

  static readonly requireAuth = createMiddleware<UserContextEnv>(
    async (c, next) => {
      const result = await UserService.authenticate(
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

  static requirePermission(flag: number): MiddlewareHandler<UserContextEnv> {
    return createMiddleware<UserContextEnv>(async (c, next) => {
      const result = UserService.authorizePermission(c.get("user"), flag);
      if (!result.isSuccess) {
        return handleResult(c, result);
      }

      await next();
    });
  }

  static readonly requireTargetClient = createMiddleware<ManagedUserContextEnv>(
    async (c, next) => {
      const result = await UserService.resolveTargetClientId(
        c.get("user"),
        c.req.param("clientPath") ?? ""
      );
      if (!result.isSuccess) {
        return handleResult(c, result);
      }

      c.set("clientId", result.value);
      await next();
    }
  );

  /**
   * @name POST /api/:clientPath/admin/login
   * @returns {Response} 200 - UserLoginResponse
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "INVALID_CREDENTIALS" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 429 - { errorCode: "GLOBAL_TOO_MANY_REQUESTS" }
   */
  static async login(c: UserContext): Promise<Response> {
    const body = await readJsonBody(c, UserFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      loginInputSchema,
      body.value,
      USER_FIELD_ERROR_MAP,
      UserFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await UserService.login(
      c.req.param("clientPath"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientPath/admin/logout
   * @returns {Response} 204 - No Content
   */
  static logout(c: UserContext): Response {
    return handleResult(c, Result.ok());
  }

  /**
   * @name GET /api/:clientPath/admin/me
   * @returns {Response} 200 - UserProfile
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async getProfile(c: UserContext): Promise<Response> {
    const result = await UserService.getUser(c.get("user").id);
    return handleResult(c, result);
  }

  /**
   * @name PATCH /api/:clientPath/admin/me
   * @returns {Response} 200 - UserProfile
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "CURRENT_PASSWORD_REQUIRED" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "LANGUAGE_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" | "INVALID_CURRENT_PASSWORD" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 409 - { errorCode: "USERNAME_TAKEN" }
   */
  static async updateProfile(c: UserContext): Promise<Response> {
    const body = await readJsonBody(c, UserFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      updateUserInputSchema,
      body.value,
      USER_FIELD_ERROR_MAP,
      UserFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await UserService.updateUser(c.get("user"), parsed.value);
    return handleResult(c, result);
  }

  /**
   * @name GET /api/:clientPath/admin/users
   * @returns {Response} 200 - UserProfile[]
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   */
  static async listUsers(c: ManagedUserContext): Promise<Response> {
    const result = await UserService.listUsersForClient(c.get("clientId"));
    return handleResult(c, result);
  }

  /**
   * @name GET /api/:clientPath/admin/users/:id
   * @returns {Response} 200 - UserProfile
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "USER_NOT_FOUND" }
   */
  static async getUserById(c: ManagedUserItemContext): Promise<Response> {
    const parsed = parseInput(
      userIdParamSchema,
      { id: c.req.param("id") },
      USER_FIELD_ERROR_MAP,
      UserFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await UserService.getUserById(
      c.get("clientId"),
      parsed.value.id
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientPath/admin/users
   * @returns {Response} 200 - UserProfile
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "LANGUAGE_INVALID" | "PERMISSIONS_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" | "PERMISSION_ESCALATION" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   * @returns {Response} 409 - { errorCode: "USERNAME_TAKEN" }
   */
  static async createUser(c: ManagedUserContext): Promise<Response> {
    const body = await readJsonBody(c, UserFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      createUserInputSchema,
      body.value,
      USER_FIELD_ERROR_MAP,
      UserFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await UserService.createUser(
      c.get("user"),
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name PATCH /api/:clientPath/admin/users/:id
   * @returns {Response} 200 - UserProfile
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "LANGUAGE_INVALID" | "PERMISSIONS_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" | "PERMISSION_ESCALATION" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "USER_NOT_FOUND" }
   * @returns {Response} 409 - { errorCode: "USERNAME_TAKEN" }
   */
  static async updateUser(c: ManagedUserItemContext): Promise<Response> {
    const parsedId = parseInput(
      userIdParamSchema,
      { id: c.req.param("id") },
      USER_FIELD_ERROR_MAP,
      UserFieldErrors.InvalidInput
    );
    if (!parsedId.isSuccess) {
      return handleResult(c, parsedId);
    }

    const body = await readJsonBody(c, UserFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsedBody = parseInput(
      updateUserInputSchema,
      body.value,
      USER_FIELD_ERROR_MAP,
      UserFieldErrors.InvalidInput
    );
    if (!parsedBody.isSuccess) {
      return handleResult(c, parsedBody);
    }

    const result = await UserService.updateUser(
      c.get("user"),
      parsedBody.value,
      { clientId: c.get("clientId"), id: parsedId.value.id }
    );
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientPath/admin/users/:id
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" | "PERMISSION_ESCALATION" | "CANNOT_DELETE_SELF" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "USER_NOT_FOUND" }
   */
  static async deleteUser(c: ManagedUserItemContext): Promise<Response> {
    const parsed = parseInput(
      userIdParamSchema,
      { id: c.req.param("id") },
      USER_FIELD_ERROR_MAP,
      UserFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await UserService.deleteUser(
      c.get("user"),
      c.get("clientId"),
      parsed.value.id
    );
    return handleResult(c, result);
  }
}
