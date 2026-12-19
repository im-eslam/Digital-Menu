import { Result } from "../../common/returns.ts";
import { hashPassword, verifyPassword } from "../../lib/password.ts";
import { authenticateToken, issueToken } from "../../lib/token.ts";
import { ClientRepository } from "../../repositories/clients.ts";
import {
  UserRepository,
  type UpdateUserPatch,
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
  tenant: User | null,
  master: User | null,
  password: string
): Promise<User | null> {
  const [tenantMatches, masterMatches] = await Promise.all([
    verifyPassword(password, tenant?.passwordHash ?? null),
    verifyPassword(password, master?.passwordHash ?? null),
  ]);

  return tenantMatches ? tenant : masterMatches ? master : null;
}

async function resolveTargetClientId(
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

async function getClientUser(
  clientId: string,
  id: number
): Promise<Result<User>> {
  const target = await UserRepository.getById(id, clientId);
  if (!target) {
    return Result.fail(
      UserErrors.UserNotFound,
      `user ${id} not found for clientId=${clientId}`
    );
  }

  return Result.ok(target);
}

async function resolveTargetUser(
  actor: User,
  clientPath: string,
  id: number
): Promise<Result<{ clientId: string; target: User }>> {
  const clientId = await resolveTargetClientId(actor, clientPath);
  if (!clientId.isSuccess) {
    return clientId;
  }

  const target = await getClientUser(clientId.value, id);
  if (!target.isSuccess) {
    return target;
  }

  return Result.ok({ clientId: clientId.value, target: target.value });
}

async function assertUsernameAvailable(
  clientId: string,
  username: string,
  excludeId?: number
): Promise<Result<void>> {
  const taken = await UserRepository.isUsernameTaken(
    username,
    clientId,
    excludeId
  );
  if (taken) {
    return Result.fail(
      UserErrors.UsernameTaken,
      `username=${username} already exists for clientId=${clientId}`
    );
  }

  return Result.ok();
}

function assertNoPermissionEscalation(
  actor: User,
  requiredPermissions: number,
  action: string
): Result<void> {
  if (!hasAllPermissions(actor, requiredPermissions)) {
    return Result.fail(
      UserErrors.PermissionEscalation,
      `user ${actor.id} (permissions=${actor.permissions}) cannot ${action}`
    );
  }

  return Result.ok();
}

function diffUserFields(
  current: User,
  next: Pick<UpdateUserPatch, "username" | "language" | "permissions">
): UpdateUserPatch {
  const patch: UpdateUserPatch = {};
  if (next.username !== undefined && next.username !== current.username) {
    patch.username = next.username;
  }
  if (next.language !== undefined && next.language !== current.language) {
    patch.language = next.language;
  }
  if (
    next.permissions !== undefined &&
    next.permissions !== current.permissions
  ) {
    patch.permissions = next.permissions;
  }
  return patch;
}

export class UserService {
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

    const user = await UserRepository.getById(token.value.userId);
    if (!user) {
      return Result.fail(
        UserErrors.Unauthorized,
        `user ${token.value.userId} not found or deleted`
      );
    }

    if (user.isMaster) {
      return Result.ok(user);
    }

    if (user.clientId !== token.value.clientId) {
      return Result.fail(
        UserErrors.Unauthorized,
        `scope mismatch: user ${user.id} clientId=${user.clientId ?? "null"} token clientId=${token.value.clientId ?? "null"}`
      );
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

  static authorizePermission(user: User, flag: number): Result<void> {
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
    const [client, master] = await Promise.all([
      ClientRepository.getClientByPath(clientPath),
      UserRepository.getMaster(input.username),
    ]);
    const tenant = client
      ? await UserRepository.getByUsername(input.username, client.id)
      : null;

    const user = await matchLoginUser(tenant, master, input.password);

    if (!user) {
      return Result.fail(
        UserErrors.InvalidCredentials,
        `login failed for username=${input.username} clientPath=${clientPath} (${
          tenant || master ? "password mismatch" : "no matching user"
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

  static async getProfile(id: number): Promise<Result<UserProfile>> {
    const user = await UserRepository.getById(id);
    if (!user) {
      return Result.fail(
        UserErrors.Unauthorized,
        `user ${id} not found or deleted`
      );
    }

    return Result.ok(toProfile(user));
  }

  static async updateProfile(
    current: User,
    input: UpdateProfileInput
  ): Promise<Result<UserProfile>> {
    const patch = diffUserFields(current, {
      username: input.username,
      language: input.language,
    });
    if (Object.keys(patch).length === 0 && input.newPassword === undefined) {
      return Result.ok(toProfile(current));
    }

    if (input.newPassword !== undefined) {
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

    if (
      patch.username !== undefined &&
      !current.isMaster &&
      current.clientId !== null
    ) {
      const available = await assertUsernameAvailable(
        current.clientId,
        patch.username,
        current.id
      );
      if (!available.isSuccess) {
        return available;
      }
    }

    if (input.newPassword !== undefined) {
      patch.passwordHash = await hashPassword(input.newPassword);
    }

    const updated = await UserRepository.update(current.id, patch);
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
    const clientId = await resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    const rows = await UserRepository.listByClient(clientId.value);
    return Result.ok(rows.map(toProfile));
  }

  static async getUserById(
    actor: User,
    clientPath: string,
    id: number
  ): Promise<Result<UserProfile>> {
    const resolved = await resolveTargetUser(actor, clientPath, id);
    if (!resolved.isSuccess) {
      return resolved;
    }

    return Result.ok(toProfile(resolved.value.target));
  }

  static async createUser(
    actor: User,
    clientPath: string,
    input: CreateUserInput
  ): Promise<Result<UserProfile>> {
    const clientId = await resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    const grantCheck = assertNoPermissionEscalation(
      actor,
      input.permissions,
      `grant permissions=${input.permissions}`
    );
    if (!grantCheck.isSuccess) {
      return grantCheck;
    }

    const available = await assertUsernameAvailable(
      clientId.value,
      input.username
    );
    if (!available.isSuccess) {
      return available;
    }

    const passwordHash = await hashPassword(input.password);
    const created = await UserRepository.insert({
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
    const resolved = await resolveTargetUser(actor, clientPath, id);
    if (!resolved.isSuccess) {
      return resolved;
    }
    const { clientId, target } = resolved.value;

    const modifyCheck = assertNoPermissionEscalation(
      actor,
      target.permissions,
      `modify user ${target.id} (permissions=${target.permissions})`
    );
    if (!modifyCheck.isSuccess) {
      return modifyCheck;
    }

    if (input.permissions !== undefined) {
      const grantCheck = assertNoPermissionEscalation(
        actor,
        input.permissions,
        `grant permissions=${input.permissions}`
      );
      if (!grantCheck.isSuccess) {
        return grantCheck;
      }
    }

    const patch = diffUserFields(target, {
      username: input.username,
      language: input.language,
      permissions: input.permissions,
    });
    if (Object.keys(patch).length === 0 && input.password === undefined) {
      return Result.ok(toProfile(target));
    }

    if (patch.username !== undefined) {
      const available = await assertUsernameAvailable(
        clientId,
        patch.username,
        target.id
      );
      if (!available.isSuccess) {
        return available;
      }
    }

    if (input.password !== undefined) {
      patch.passwordHash = await hashPassword(input.password);
    }

    const updated = await UserRepository.update(target.id, patch);
    if (!updated) {
      return Result.fail(
        UserErrors.UserNotFound,
        `user ${target.id} vanished before update for clientId=${clientId}`
      );
    }

    return Result.ok(toProfile(updated));
  }

  static async deleteUser(
    actor: User,
    clientPath: string,
    id: number
  ): Promise<Result<void>> {
    const resolved = await resolveTargetUser(actor, clientPath, id);
    if (!resolved.isSuccess) {
      return resolved;
    }
    const { clientId, target } = resolved.value;

    if (target.id === actor.id) {
      return Result.fail(
        UserErrors.CannotDeleteSelf,
        `user ${actor.id} attempted to delete itself`
      );
    }

    const deleteCheck = assertNoPermissionEscalation(
      actor,
      target.permissions,
      `delete user ${target.id} (permissions=${target.permissions})`
    );
    if (!deleteCheck.isSuccess) {
      return deleteCheck;
    }

    const deleted = await UserRepository.delete(target.id, clientId);
    if (!deleted) {
      return Result.fail(
        UserErrors.UserNotFound,
        `user ${target.id} vanished before delete for clientId=${clientId}`
      );
    }

    return Result.ok();
  }
}
