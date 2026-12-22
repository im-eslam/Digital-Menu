import { Hono, type Context } from "hono";
import { handleResult, readJsonBody } from "../../common/http.ts";
import { parseInput } from "../../common/validation.ts";
import { USER_PERMISSIONS } from "../../models/users.ts";
import {
  AuthController,
  type AuthContextEnv,
  type AuthUserContextEnv,
} from "../auth/controller.ts";
import {
  createUserInputSchema,
  updateProfileInputSchema,
  updateUserInputSchema,
  userIdParamSchema,
} from "./dtos/user-write-dto.ts";
import { USER_FIELD_ERROR_MAP, UserFieldErrors } from "./errors.ts";
import { UsersService } from "./service.ts";

type ProfileContext = Context<AuthUserContextEnv, "/:clientPath/*">;
type UserContext = Context<AuthContextEnv, "/:clientPath/*">;
type UserItemContext = Context<AuthContextEnv, "/:clientPath/admin/users/:id">;

export class UsersController {
  static routes(): Hono<AuthContextEnv> {
    const router = new Hono<AuthContextEnv>();
    router.get(
      "/:clientPath/admin/me",
      AuthController.requireUser,
      UsersController.getProfile
    );
    router.patch(
      "/:clientPath/admin/me",
      AuthController.requireUser,
      UsersController.updateProfile
    );
    router.get(
      "/:clientPath/admin/users",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.manageUsers),
      UsersController.listUsers
    );
    router.get(
      "/:clientPath/admin/users/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.manageUsers),
      UsersController.getUserById
    );
    router.post(
      "/:clientPath/admin/users",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.manageUsers),
      UsersController.createUser
    );
    router.patch(
      "/:clientPath/admin/users/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.manageUsers),
      UsersController.updateUser
    );
    router.delete(
      "/:clientPath/admin/users/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.manageUsers),
      UsersController.deleteUser
    );
    return router;
  }

  /**
   * @name GET /api/:clientPath/admin/me
   * @returns {Response} 200 - UserProfile
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async getProfile(c: ProfileContext): Promise<Response> {
    // id is token-derived via requireUser — never a route param
    const result = await UsersService.getProfile(c.get("user").id);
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
  static async updateProfile(c: ProfileContext): Promise<Response> {
    const body = await readJsonBody(c, UserFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      updateProfileInputSchema,
      body.value,
      USER_FIELD_ERROR_MAP,
      UserFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    // id is token-derived via requireUser — never a route param
    const result = await UsersService.updateProfile(
      c.get("user").id,
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name GET /api/:clientPath/admin/users
   * @returns {Response} 200 - UserProfile[]
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   */
  static async listUsers(c: UserContext): Promise<Response> {
    const result = await UsersService.listUsersForClient(c.get("clientId"));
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
  static async getUserById(c: UserItemContext): Promise<Response> {
    const parsed = parseInput(
      userIdParamSchema,
      { id: c.req.param("id") },
      USER_FIELD_ERROR_MAP,
      UserFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await UsersService.getByIdForClient(
      parsed.value.id,
      c.get("clientId")
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientPath/admin/users
   * @returns {Response} 200 - UserProfile
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "LANGUAGE_INVALID" | "PERMISSIONS_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   * @returns {Response} 409 - { errorCode: "USERNAME_TAKEN" }
   */
  static async createUser(c: UserContext): Promise<Response> {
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

    const result = await UsersService.createUserForClient(
      c.get("user"),
      c.get("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name PATCH /api/:clientPath/admin/users/:id
   * @returns {Response} 200 - UserProfile
   * @returns {Response} 400 - { errorCode: "USERNAME_REQUIRED" | "USERNAME_TOO_SHORT" | "USERNAME_TOO_LONG" | "USERNAME_INVALID_FORMAT" | "CURRENT_PASSWORD_REQUIRED" | "PASSWORD_REQUIRED" | "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "LANGUAGE_INVALID" | "PERMISSIONS_INVALID" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "USER_NOT_FOUND" }
   * @returns {Response} 409 - { errorCode: "USERNAME_TAKEN" }
   */
  static async updateUser(c: UserItemContext): Promise<Response> {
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

    const result = await UsersService.updateUserForClient(
      c.get("user"),
      { clientId: c.get("clientId"), id: parsedId.value.id },
      parsedBody.value
    );
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientPath/admin/users/:id
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" | "CANNOT_DELETE_SELF" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "USER_NOT_FOUND" }
   */
  static async deleteUser(c: UserItemContext): Promise<Response> {
    const parsed = parseInput(
      userIdParamSchema,
      { id: c.req.param("id") },
      USER_FIELD_ERROR_MAP,
      UserFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await UsersService.deleteUserForClient(
      c.get("user"),
      c.get("clientId"),
      parsed.value.id
    );
    return handleResult(c, result);
  }
}
