import { Result } from "../../common/returns.ts";
import { hashPassword, verifyPassword } from "../../lib/password.ts";
import {
  UserRepository,
  type UpdateUserPatch,
  type User,
} from "../../repositories/users.ts";
import { AuthErrors } from "../auth/errors.ts";
import { AuthService } from "../auth/service.ts";
import type { UserProfile } from "./dtos/user-read-dto.ts";
import type {
  CreateUserInput,
  UpdateProfileInput,
  UpdateUserInput,
} from "./dtos/user-write-dto.ts";
import { UserErrors, UserFieldErrors } from "./errors.ts";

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

async function getClientUser(
  id: number,
  clientId: string
): Promise<Result<User>> {
  const target = await UserRepository.getById(id);
  if (!target || target.clientId !== clientId || target.isMaster) {
    return Result.fail(
      UserErrors.UserNotFound,
      `user ${id} not found for clientId=${clientId}`
    );
  }
  return Result.ok(target);
}

async function assertUsernameAvailable(
  clientId: string | null,
  username: string,
  excludeId?: number
): Promise<Result<void>> {
  const taken = await UserRepository.isUsernameTaken(username, {
    clientId,
    excludeId,
    includeMaster: true,
  });
  if (taken) {
    return Result.fail(
      UserErrors.UsernameTaken,
      `username=${username} is unavailable for clientId=${clientId ?? "null"}`
    );
  }
  return Result.ok();
}

export class UsersService {
  static async getProfile(id: number): Promise<Result<UserProfile>> {
    const user = await UserRepository.getById(id);
    if (!user) {
      return Result.fail(
        AuthErrors.Unauthorized,
        `user ${id} not found or deleted`
      );
    }
    return Result.ok(toProfile(user));
  }

  static async updateProfile(
    id: number,
    input: UpdateProfileInput
  ): Promise<Result<UserProfile>> {
    const current = await UserRepository.getById(id);
    if (!current) {
      return Result.fail(
        AuthErrors.Unauthorized,
        `user ${id} not found or deleted`
      );
    }

    const patch = diffUserFields(current, {
      username: input.username,
      language: input.language,
      permissions: undefined,
    });
    if (Object.keys(patch).length === 0 && input.password === undefined) {
      return Result.ok(toProfile(current));
    }

    if (input.password !== undefined) {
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

    if (patch.username !== undefined) {
      const available = await assertUsernameAvailable(
        current.clientId,
        patch.username,
        current.id
      );
      if (!available.isSuccess) {
        return available;
      }
    }

    if (input.password !== undefined) {
      patch.passwordHash = await hashPassword(input.password);
    }

    const updated = await UserRepository.update(current.id, patch);
    if (!updated) {
      return Result.fail(
        AuthErrors.Unauthorized,
        `user ${current.id} (clientId=${current.clientId ?? "null"}) vanished before update`
      );
    }

    return Result.ok(toProfile(updated));
  }

  static async getByIdForClient(
    id: number,
    clientId: string
  ): Promise<Result<UserProfile>> {
    const target = await getClientUser(id, clientId);
    if (!target.isSuccess) {
      return target;
    }
    return Result.ok(toProfile(target.value));
  }

  static async listUsersForClient(
    clientId: string
  ): Promise<Result<UserProfile[]>> {
    const rows = await UserRepository.listByClient(clientId);
    return Result.ok(rows.map(toProfile));
  }

  static async createUserForClient(
    actor: User,
    clientId: string,
    input: CreateUserInput
  ): Promise<Result<UserProfile>> {
    const grantCheck = AuthService.authorizePermission(
      actor,
      input.permissions
    );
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

  static async updateUserForClient(
    actor: User,
    target: { clientId: string; id: number },
    input: UpdateUserInput
  ): Promise<Result<UserProfile>> {
    const resolved = await getClientUser(target.id, target.clientId);
    if (!resolved.isSuccess) {
      return resolved;
    }
    const current = resolved.value;

    if (current.id === actor.id) {
      return Result.fail(
        UserErrors.CannotUpdateSelf,
        `user ${actor.id} attempted to update itself`
      );
    }

    const modifyCheck = AuthService.authorizePermission(
      actor,
      current.permissions
    );
    if (!modifyCheck.isSuccess) {
      return modifyCheck;
    }

    if (input.permissions !== undefined) {
      const grantCheck = AuthService.authorizePermission(
        actor,
        input.permissions
      );
      if (!grantCheck.isSuccess) {
        return grantCheck;
      }
    }

    const patch = diffUserFields(current, {
      username: input.username,
      language: input.language,
      permissions: input.permissions,
    });
    if (Object.keys(patch).length === 0 && input.password === undefined) {
      return Result.ok(toProfile(current));
    }

    if (patch.username !== undefined) {
      const available = await assertUsernameAvailable(
        current.clientId,
        patch.username,
        current.id
      );
      if (!available.isSuccess) {
        return available;
      }
    }

    if (input.password !== undefined) {
      patch.passwordHash = await hashPassword(input.password);
    }

    const updated = await UserRepository.update(current.id, patch);
    if (!updated) {
      return Result.fail(
        UserErrors.UserNotFound,
        `user ${current.id} vanished before update for clientId=${current.clientId}`
      );
    }

    return Result.ok(toProfile(updated));
  }

  static async deleteUserForClient(
    actor: User,
    clientId: string,
    id: number
  ): Promise<Result<void>> {
    const resolved = await getClientUser(id, clientId);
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

    const deleteCheck = AuthService.authorizePermission(
      actor,
      target.permissions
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
