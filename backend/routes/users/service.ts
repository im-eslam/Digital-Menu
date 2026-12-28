import { Result, type AppError } from "../../common/returns.ts";
import { hashPassword, verifyPassword } from "../../lib/password.ts";
import type { User } from "../../models/users.ts";
import {
  UserRepository,
  type UpdateUserPatch,
} from "../../repositories/users.ts";
import { AuthErrors } from "../auth/errors.ts";
import { AuthService } from "../auth/service.ts";
import { toUser, type UserProfile } from "./dtos/user-read-dto.ts";
import type {
  CreateUserInput,
  UpdateProfileInput,
  UpdateUserInput,
} from "./dtos/user-write-dto.ts";
import { UserErrors, UserFieldErrors } from "./errors.ts";

async function getClientUser(
  clientId: string,
  id: number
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
  });
  if (taken) {
    return Result.fail(
      UserErrors.UsernameTaken,
      `username=${username} is unavailable for clientId=${clientId ?? "null"}`
    );
  }
  return Result.ok();
}

async function applyUserUpdate(
  current: User,
  input: UpdateUserInput,
  onMissing: AppError
): Promise<Result<UserProfile>> {
  const patch: UpdateUserPatch = {};

  if (input.username !== undefined && input.username !== current.username) {
    const available = await assertUsernameAvailable(
      current.clientId,
      input.username,
      current.id
    );
    if (!available.isSuccess) {
      return available;
    }
    patch.username = input.username;
  }
  if (input.language !== undefined) patch.language = input.language;
  if (input.permissions !== undefined) patch.permissions = input.permissions;
  if (input.password !== undefined) {
    patch.passwordHash = await hashPassword(input.password);
  }

  if (Object.keys(patch).length === 0) {
    return Result.ok(toUser(current));
  }

  const updated = await UserRepository.update(current.id, patch);
  if (!updated) {
    return Result.fail(
      onMissing,
      `user ${current.id} (clientId=${current.clientId ?? "null"}) vanished before update`
    );
  }

  return Result.ok(toUser(updated));
}

export class UsersService {
  static async updateProfile(
    current: User,
    input: UpdateProfileInput
  ): Promise<Result<UserProfile>> {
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

    return applyUserUpdate(
      current,
      {
        username: input.username,
        password: input.password,
        language: input.language,
      },
      AuthErrors.Unauthorized
    );
  }

  static async list(clientId: string): Promise<Result<UserProfile[]>> {
    const rows = await UserRepository.listByClient(clientId);
    return Result.ok(rows.map(toUser));
  }

  static async getById(
    clientId: string,
    id: number
  ): Promise<Result<UserProfile>> {
    const target = await getClientUser(clientId, id);
    if (!target.isSuccess) {
      return target;
    }
    return Result.ok(toUser(target.value));
  }

  static async create(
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

    return Result.ok(toUser(created));
  }

  static async update(
    actor: User,
    clientId: string,
    id: number,
    input: UpdateUserInput
  ): Promise<Result<UserProfile>> {
    const resolved = await getClientUser(clientId, id);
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

    return applyUserUpdate(current, input, UserErrors.UserNotFound);
  }

  static async delete(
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
