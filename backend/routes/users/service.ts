import { Result } from "../../common/returns.ts";
import { hashPassword, verifyPassword } from "../../lib/password.ts";
import {
  authenticateToken,
  issueToken,
  type TokenPayload,
} from "../../lib/token.ts";
import { ClientRepository, type Client } from "../../repositories/clients.ts";
import {
  UserRepository,
  type UpdateUserPatch,
  type User,
} from "../../repositories/users.ts";
import type { UserLoginResponse, UserProfile } from "./dtos/user-read-dto.ts";
import type {
  CreateUserInput,
  LoginInput,
  UpdateUserInput,
} from "./dtos/user-write-dto.ts";
import { UserErrors, UserFieldErrors } from "./errors.ts";

// #region Shared helpers
function hasNeededPermissions(user: User, required: number): boolean {
  return user.isMaster || (user.permissions & required) === required;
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
// #endregion

// #region Authenticate / Login
async function decodeToken(
  authorizationHeader: string | undefined
): Promise<Result<TokenPayload>> {
  const token = await authenticateToken(authorizationHeader);
  if (!token.isSuccess) {
    return Result.fail(
      token.error === "expired"
        ? UserErrors.TokenExpired
        : UserErrors.Unauthorized,
      token.cause
    );
  }

  return Result.ok(token.value);
}

async function loadTokenUser(userId: number): Promise<Result<User>> {
  const user = await UserRepository.getById(userId);
  if (!user) {
    return Result.fail(
      UserErrors.Unauthorized,
      `user ${userId} not found or deleted`
    );
  }

  return Result.ok(user);
}

async function verifyTenantScope(
  user: User,
  token: TokenPayload,
  clientPath: string
): Promise<Result<void>> {
  if (user.clientId !== token.clientId) {
    return Result.fail(
      UserErrors.Unauthorized,
      `scope mismatch: user ${user.id} clientId=${user.clientId} token clientId=${token.clientId ?? "null"}`
    );
  }

  const client = await ClientRepository.getByPath(clientPath);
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

  return Result.ok();
}

async function resolveLoginCandidate(
  username: string,
  client: Client | null,
  master: User | null
): Promise<User | null> {
  if (master !== null && master.username === username) {
    return master;
  }

  if (client !== null) {
    return UserRepository.getByUsername(username, client.id);
  }

  return null;
}
// #endregion

// #region Tenant resolution
async function getClientUser(
  clientId: string,
  id: number
): Promise<Result<User>> {
  const target = await UserRepository.getTenantById(id, clientId);
  if (!target) {
    return Result.fail(
      UserErrors.UserNotFound,
      `user ${id} not found for clientId=${clientId}`
    );
  }

  return Result.ok(target);
}
// #endregion

// #region Username & permission guards
async function assertUsernameAvailable(
  clientId: string,
  username: string,
  excludeId?: number
): Promise<Result<void>> {
  const taken = await UserRepository.isUsernameTaken(username, clientId, {
    excludeId,
    includeMaster: true,
  });
  if (taken) {
    return Result.fail(
      UserErrors.UsernameTaken,
      `username=${username} is unavailable for clientId=${clientId}`
    );
  }

  return Result.ok();
}

function assertNoPermissionEscalation(
  actor: User,
  requiredPermissions: number,
  action: string
): Result<void> {
  if (!hasNeededPermissions(actor, requiredPermissions)) {
    return Result.fail(
      UserErrors.PermissionEscalation,
      `user ${actor.id} (permissions=${actor.permissions}) cannot ${action}`
    );
  }

  return Result.ok();
}

function assertCanGrantPermissions(
  actor: User,
  permissions: number
): Result<void> {
  return assertNoPermissionEscalation(
    actor,
    permissions,
    `grant permissions=${permissions}`
  );
}
// #endregion

export class UserService {
  static async authenticate(
    authorizationHeader: string | undefined,
    clientPath: string
  ): Promise<Result<User>> {
    const token = await decodeToken(authorizationHeader);
    if (!token.isSuccess) {
      return token;
    }

    const user = await loadTokenUser(token.value.userId);
    if (!user.isSuccess) {
      return user;
    }

    if (user.value.isMaster) {
      return Result.ok(user.value);
    }

    const scope = await verifyTenantScope(user.value, token.value, clientPath);
    if (!scope.isSuccess) {
      return scope;
    }

    return Result.ok(user.value);
  }

  static authorizePermission(user: User, flag: number): Result<void> {
    if (!hasNeededPermissions(user, flag)) {
      return Result.fail(
        UserErrors.InsufficientPermissions,
        `user ${user.id} (clientId=${user.clientId}, permissions=${user.permissions}) lacks permission flag ${flag}`
      );
    }

    return Result.ok();
  }

  static async resolveTargetClientId(
    user: User,
    clientPath: string
  ): Promise<Result<string>> {
    if (user.clientId !== null) {
      return Result.ok(user.clientId);
    }

    const client = await ClientRepository.getByPath(clientPath);
    if (!client) {
      return Result.fail(UserErrors.ClientNotFound, `clientPath=${clientPath}`);
    }

    return Result.ok(client.id);
  }

  static async login(
    clientPath: string,
    input: LoginInput
  ): Promise<Result<UserLoginResponse>> {
    const [client, master] = await Promise.all([
      ClientRepository.getByPath(clientPath),
      UserRepository.getMaster(),
    ]);

    const candidate = await resolveLoginCandidate(
      input.username,
      client,
      master
    );

    const passwordMatches = await verifyPassword(
      input.password,
      candidate?.passwordHash ?? null
    );
    if (!candidate || !passwordMatches) {
      return Result.fail(
        UserErrors.InvalidCredentials,
        `login failed for username=${input.username} clientPath=${clientPath} (${
          candidate ? "password mismatch" : "no matching user"
        })`
      );
    }

    if (!candidate.isMaster && !client?.isActive) {
      return Result.fail(
        UserErrors.ClientInactive,
        `client ${candidate.clientId} inactive`
      );
    }

    const token = await issueToken(candidate.id, candidate.clientId);
    return Result.ok({ token, user: toProfile(candidate) });
  }

  static async getUser(id: number): Promise<Result<UserProfile>> {
    const user = await UserRepository.getById(id);
    if (!user) {
      return Result.fail(
        UserErrors.Unauthorized,
        `user ${id} not found or deleted`
      );
    }

    return Result.ok(toProfile(user));
  }

  static async listUsersForClient(
    clientId: string
  ): Promise<Result<UserProfile[]>> {
    const rows = await UserRepository.listByClient(clientId);
    return Result.ok(rows.map(toProfile));
  }

  static async getUserById(
    clientId: string,
    id: number
  ): Promise<Result<UserProfile>> {
    const target = await getClientUser(clientId, id);
    if (!target.isSuccess) {
      return target;
    }

    return Result.ok(toProfile(target.value));
  }

  static async createUser(
    actor: User,
    clientId: string,
    input: CreateUserInput
  ): Promise<Result<UserProfile>> {
    const grantCheck = assertCanGrantPermissions(actor, input.permissions);
    if (!grantCheck.isSuccess) {
      return grantCheck;
    }

    const available = await assertUsernameAvailable(clientId, input.username);
    if (!available.isSuccess) {
      return available;
    }

    const passwordHash = await hashPassword(input.password);
    const created = await UserRepository.insert({
      isMaster: false,
      clientId,
      username: input.username,
      passwordHash,
      language: input.language,
      permissions: input.permissions,
    });

    return Result.ok(toProfile(created));
  }

  static async updateUser(
    actor: User,
    input: UpdateUserInput,
    target?: { clientId: string; id: number }
  ): Promise<Result<UserProfile>> {
    const isSelf = target === undefined;

    // 1. Resolve target user & check authorization
    let current: User;

    if (isSelf) {
      if (input.permissions !== undefined) {
        return Result.fail(
          UserFieldErrors.InvalidInput,
          `user ${actor.id} cannot modify permissions via profile update`
        );
      }

      current = actor;
    } else {
      const resolved = await getClientUser(target.clientId, target.id);
      if (!resolved.isSuccess) {
        return resolved;
      }

      current = resolved.value;

      const modifyCheck = assertNoPermissionEscalation(
        actor,
        current.permissions,
        `modify user ${current.id} (permissions=${current.permissions})`
      );
      if (!modifyCheck.isSuccess) {
        return modifyCheck;
      }

      if (input.permissions !== undefined) {
        const grantCheck = assertCanGrantPermissions(actor, input.permissions);
        if (!grantCheck.isSuccess) {
          return grantCheck;
        }
      }
    }

    // 2. Compute diff & skip no-op updates
    const patch = diffUserFields(current, {
      username: input.username,
      language: input.language,
      permissions: input.permissions,
    });
    if (Object.keys(patch).length === 0 && input.password === undefined) {
      return Result.ok(toProfile(current));
    }

    // 3. Verify currentPassword on self password changes
    if (isSelf && input.password !== undefined) {
      if (input.currentPassword === undefined) {
        return Result.fail(
          UserFieldErrors.CurrentPasswordRequired,
          `missing currentPassword for user ${current.id} (clientId=${current.clientId ?? "null"})`
        );
      }

      const currentPasswordMatches = await verifyPassword(
        input.currentPassword,
        current.passwordHash
      );
      if (!currentPasswordMatches) {
        return Result.fail(
          UserErrors.InvalidCurrentPassword,
          `invalid currentPassword for user ${current.id} (clientId=${current.clientId ?? "null"})`
        );
      }
    }

    // 4. Enforce username availability for tenant users
    if (patch.username !== undefined && current.clientId !== null) {
      const available = await assertUsernameAvailable(
        current.clientId,
        patch.username,
        current.id
      );
      if (!available.isSuccess) {
        return available;
      }
    }

    // 5. Hash new password & persist update
    if (input.password !== undefined) {
      patch.passwordHash = await hashPassword(input.password);
    }

    const updated = await UserRepository.update(current.id, patch);
    if (!updated) {
      return Result.fail(
        isSelf ? UserErrors.Unauthorized : UserErrors.UserNotFound,
        isSelf
          ? `user ${current.id} (clientId=${current.clientId ?? "null"}) vanished before update`
          : `user ${current.id} vanished before update for clientId=${current.clientId}`
      );
    }

    return Result.ok(toProfile(updated));
  }

  static async deleteUser(
    actor: User,
    clientId: string,
    id: number
  ): Promise<Result<void>> {
    const resolved = await getClientUser(clientId, id);
    if (!resolved.isSuccess) {
      return resolved;
    }
    const target = resolved.value;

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
