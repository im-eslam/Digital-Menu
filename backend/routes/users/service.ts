import { Result } from "../../common/returns.ts";
import { ClientRepository } from "../../repositories/clients.ts";
import {
  deleteUsers,
  getUserByClientAndUsername,
  getUserById,
  getUsersByClient,
  getUsersByUsername,
  insertUser,
  updateUser,
  type User,
} from "../../repositories/users.ts";
import type { UserLoginResponse, UserProfile } from "./dtos/user-read-dto.ts";
import type {
  CreateUserInput,
  LoginInput,
  UpdateProfileInput,
  UpdateUserInput,
} from "./dtos/user-write-dto.ts";
import { UserErrors } from "./errors.ts";
import { hashPassword, verifyPassword } from "../../lib/password.ts";
import { authenticateToken, issueToken } from "../../lib/token.ts";

function hasAllPermissions(actor: User, required: number): boolean {
  return actor.isMaster || (actor.permissions & required) === required;
}

function toProfile(row: User): UserProfile {
  return {
    id: row.id,
    username: row.username,
    language: row.language,
    isMaster: row.isMaster,
    permissions: row.permissions,
  };
}

async function matchLoginUser(
  candidates: User[],
  clientId: string | null,
  password: string
): Promise<User | null> {
  const tenant =
    clientId !== null
      ? (candidates.find((row) => row.clientId === clientId) ?? null)
      : null;
  const master = candidates.find((row) => row.isMaster) ?? null;

  const [tenantMatches, masterMatches] = await Promise.all([
    verifyPassword(password, tenant?.passwordHash ?? null),
    verifyPassword(password, master?.passwordHash ?? null),
  ]);

  return tenantMatches ? tenant : masterMatches ? master : null;
}

export class UserService {
  private static async resolveTargetClientId(
    actor: User,
    clientPath: string
  ): Promise<Result<string>> {
    if (!actor.isMaster) {
      if (actor.clientId === null) {
        return Result.fail(
          UserErrors.Unauthorized,
          `tenant user ${actor.id} missing clientId`
        );
      }
      return Result.ok(actor.clientId);
    }

    const client = await ClientRepository.getClientByPath(clientPath);
    if (!client) {
      return Result.fail(UserErrors.ClientNotFound, `clientPath=${clientPath}`);
    }

    return Result.ok(client.id);
  }

  private static async getClientUser(
    clientId: string,
    id: number
  ): Promise<Result<User>> {
    const target = await getUserById(id);
    if (!target || target.isMaster || target.clientId !== clientId) {
      return Result.fail(
        UserErrors.UserNotFound,
        `user ${id} not found for clientId=${clientId}`
      );
    }

    return Result.ok(target);
  }

  private static async assertUsernameAvailable(
    clientId: string,
    username: string
  ): Promise<Result> {
    const existing = await getUserByClientAndUsername(clientId, username);
    if (existing) {
      return Result.fail(
        UserErrors.UsernameTaken,
        `username=${username} already exists for clientId=${clientId}`
      );
    }

    return Result.ok();
  }

  static async authenticate(
    authorizationHeader: string | undefined,
    clientPath: string
  ): Promise<Result<User>> {
    const token = await authenticateToken(authorizationHeader);
    if (!token.isSuccess) {
      return Result.fail(
        token.error === "expired"
          ? UserErrors.TokenExpired
          : UserErrors.Unauthorized,
        token.cause
      );
    }

    const user = await getUserById(token.value.userId);
    if (!user || user.clientId !== token.value.clientId) {
      return Result.fail(
        UserErrors.Unauthorized,
        `user ${token.value.userId} (clientId=${token.value.clientId ?? "null"}) not found or deleted`
      );
    }

    if (user.isMaster) {
      return Result.ok(user);
    }

    const client = await ClientRepository.getClientByPath(clientPath);
    if (!client || client.id !== user.clientId) {
      return Result.fail(
        UserErrors.Unauthorized,
        `scope mismatch: token clientId=${user.clientId} path=${clientPath} (resolved=${client?.id ?? "null"})`
      );
    }

    if (!client.isActive) {
      return Result.fail(
        UserErrors.ClientInactive,
        `client ${user.clientId} inactive`
      );
    }

    return Result.ok(user);
  }

  static authorizePermission(user: User, flag: number): Result {
    if (!hasAllPermissions(user, flag)) {
      return Result.fail(
        UserErrors.InsufficientPermissions,
        `user ${user.id} (clientId=${user.clientId}, permissions=${user.permissions}) lacks permission flag ${flag}`
      );
    }

    return Result.ok();
  }

  static async login(
    clientPath: string,
    input: LoginInput
  ): Promise<Result<UserLoginResponse>> {
    const candidates = await getUsersByUsername(input.username);
    const hasTenantCandidate = candidates.some((row) => !row.isMaster);

    const client = hasTenantCandidate
      ? await ClientRepository.getClientByPath(clientPath)
      : null;

    const user = await matchLoginUser(
      candidates,
      client?.id ?? null,
      input.password
    );

    if (!user) {
      return Result.fail(
        UserErrors.InvalidCredentials,
        `login failed for username=${input.username} clientPath=${clientPath} (${
          candidates.length > 0 ? "password mismatch" : "no matching user"
        })`
      );
    }

    if (!user.isMaster && !client?.isActive) {
      return Result.fail(
        UserErrors.ClientInactive,
        `client ${user.clientId} inactive`
      );
    }

    const token = await issueToken(user.id, user.clientId);
    return Result.ok({ token, user: toProfile(user) });
  }

  static getProfile(user: User): Result<UserProfile> {
    return Result.ok(toProfile(user));
  }

  static async updateProfile(
    current: User,
    input: UpdateProfileInput
  ): Promise<Result<UserProfile>> {
    const usernameChanged =
      input.username !== undefined && input.username !== current.username;
    const languageChanged =
      input.language !== undefined && input.language !== current.language;
    const passwordChanged = input.newPassword !== undefined;
    if (!usernameChanged && !languageChanged && !passwordChanged) {
      return Result.ok(toProfile(current));
    }

    if (passwordChanged) {
      const currentPasswordMatches = await verifyPassword(
        input.currentPassword ?? "",
        current.passwordHash
      );
      if (!currentPasswordMatches) {
        return Result.fail(
          UserErrors.InvalidCurrentPassword,
          `invalid currentPassword for user ${current.id} (clientId=${current.clientId ?? "null"})`
        );
      }
    }

    if (usernameChanged && !current.isMaster && current.clientId !== null) {
      const available = await UserService.assertUsernameAvailable(
        current.clientId,
        input.username!
      );
      if (!available.isSuccess) {
        return available;
      }
    }

    const updated = await updateUser(current.id, {
      username: usernameChanged ? input.username : undefined,
      language: languageChanged ? input.language : undefined,
      passwordHash: passwordChanged
        ? await hashPassword(input.newPassword!)
        : undefined,
    });

    if (!updated) {
      return Result.fail(
        UserErrors.Unauthorized,
        `user ${current.id} (clientId=${current.clientId ?? "null"}) vanished before update`
      );
    }

    return Result.ok(toProfile(updated));
  }

  static async listUsers(
    actor: User,
    clientPath: string
  ): Promise<Result<UserProfile[]>> {
    const clientId = await UserService.resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    const rows = await getUsersByClient(clientId.value);
    return Result.ok(rows.map(toProfile));
  }

  static async getUserById(
    actor: User,
    clientPath: string,
    id: number
  ): Promise<Result<UserProfile>> {
    const clientId = await UserService.resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    const targetResult = await UserService.getClientUser(clientId.value, id);
    if (!targetResult.isSuccess) {
      return targetResult;
    }
    const target = targetResult.value;

    return Result.ok(toProfile(target));
  }

  static async createUser(
    actor: User,
    clientPath: string,
    input: CreateUserInput
  ): Promise<Result<UserProfile>> {
    const clientId = await UserService.resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    if (!hasAllPermissions(actor, input.permissions)) {
      return Result.fail(
        UserErrors.PermissionEscalation,
        `user ${actor.id} (permissions=${actor.permissions}) cannot grant permissions=${input.permissions}`
      );
    }

    const available = await UserService.assertUsernameAvailable(
      clientId.value,
      input.username
    );
    if (!available.isSuccess) {
      return available;
    }

    const passwordHash = await hashPassword(input.password);
    const created = await insertUser({
      isMaster: false,
      clientId: clientId.value,
      username: input.username,
      passwordHash,
      language: input.language,
      permissions: input.permissions,
    });

    return Result.ok(toProfile(created));
  }

  static async updateUser(
    actor: User,
    clientPath: string,
    id: number,
    input: UpdateUserInput
  ): Promise<Result<UserProfile>> {
    const clientId = await UserService.resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    const targetResult = await UserService.getClientUser(clientId.value, id);
    if (!targetResult.isSuccess) {
      return targetResult;
    }
    const target = targetResult.value;

    if (!hasAllPermissions(actor, target.permissions)) {
      return Result.fail(
        UserErrors.PermissionEscalation,
        `user ${actor.id} (permissions=${actor.permissions}) cannot modify user ${target.id} (permissions=${target.permissions})`
      );
    }

    if (
      input.permissions !== undefined &&
      !hasAllPermissions(actor, input.permissions)
    ) {
      return Result.fail(
        UserErrors.PermissionEscalation,
        `user ${actor.id} (permissions=${actor.permissions}) cannot grant permissions=${input.permissions}`
      );
    }

    const usernameChanged =
      input.username !== undefined && input.username !== target.username;
    const languageChanged =
      input.language !== undefined && input.language !== target.language;
    const permissionsChanged =
      input.permissions !== undefined &&
      input.permissions !== target.permissions;
    const passwordChanged = input.password !== undefined;

    if (
      !usernameChanged &&
      !languageChanged &&
      !permissionsChanged &&
      !passwordChanged
    ) {
      return Result.ok(toProfile(target));
    }

    if (usernameChanged) {
      const available = await UserService.assertUsernameAvailable(
        clientId.value,
        input.username!
      );
      if (!available.isSuccess) {
        return available;
      }
    }

    const updated = await updateUser(target.id, {
      username: usernameChanged ? input.username : undefined,
      language: languageChanged ? input.language : undefined,
      permissions: permissionsChanged ? input.permissions : undefined,
      passwordHash: passwordChanged
        ? await hashPassword(input.password!)
        : undefined,
    });

    if (!updated) {
      return Result.fail(
        UserErrors.UserNotFound,
        `user ${target.id} vanished before update for clientId=${clientId.value}`
      );
    }

    return Result.ok(toProfile(updated));
  }

  static async deleteUser(
    actor: User,
    clientPath: string,
    id: number
  ): Promise<Result> {
    const clientId = await UserService.resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    const targetResult = await UserService.getClientUser(clientId.value, id);
    if (!targetResult.isSuccess) {
      return targetResult;
    }
    const target = targetResult.value;

    if (target.id === actor.id) {
      return Result.fail(
        UserErrors.CannotDeleteSelf,
        `user ${actor.id} attempted to delete itself`
      );
    }

    if (!hasAllPermissions(actor, target.permissions)) {
      return Result.fail(
        UserErrors.PermissionEscalation,
        `user ${actor.id} (permissions=${actor.permissions}) cannot delete user ${target.id} (permissions=${target.permissions})`
      );
    }

    const deleted = await deleteUsers(target.id);
    if (deleted === 0) {
      return Result.fail(
        UserErrors.UserNotFound,
        `user ${target.id} vanished before delete for clientId=${clientId.value}`
      );
    }

    return Result.ok();
  }
}
