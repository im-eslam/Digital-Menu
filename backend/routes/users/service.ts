import { Result, type AppError } from "../../common/returns.ts";
import { hashPassword, verifyPassword } from "../../lib/password.ts";
import type { User } from "../../models/users.ts";
import {
  UserRepository,
  type UpdateUserPatch,
} from "../../repositories/users.ts";
import { AuthErrors } from "../auth/errors.ts";
import { toUser, type UserProfile } from "./dtos/user-read-dto.ts";
import type {
  CreateUserInput,
  UpdateProfileInput,
  UpdateUserInput,
} from "./dtos/user-write-dto.ts";
import { UserErrors, UserFieldErrors } from "./errors.ts";

export class UsersService {
  static async list(clientId: string): Promise<Result<UserProfile[]>> {
    const rows = await UserRepository.listByClient(clientId);
    return Result.ok(rows.map(toUser));
  }

  static async getById(
    clientId: string,
    id: number
  ): Promise<Result<UserProfile>> {
    const user = await UsersService.getClientUser(clientId, id);
    if (!user.isSuccess) {
      return user;
    }
    return Result.ok(toUser(user.value));
  }

  static async create(
    clientId: string,
    input: CreateUserInput
  ): Promise<Result<UserProfile>> {
    const available = await UsersService.assertUsernameAvailable(
      clientId,
      input.username
    );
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

    return UsersService.applyUserUpdate(
      current,
      {
        username: input.username,
        password: input.password,
        language: input.language,
      },
      AuthErrors.Unauthorized
    );
  }

  static async update(
    clientId: string,
    id: number,
    input: UpdateUserInput,
    actorId: number
  ): Promise<Result<UserProfile>> {
    const resolved = await UsersService.getClientUser(clientId, id);
    if (!resolved.isSuccess) {
      return resolved;
    }
    const current = resolved.value;

    if (current.id === actorId) {
      return Result.fail(
        UserErrors.CannotUpdateSelf,
        `user ${actorId} attempted to update itself`
      );
    }

    return UsersService.applyUserUpdate(
      current,
      input,
      UserErrors.UserNotFound
    );
  }

  static async delete(
    clientId: string,
    id: number,
    actorId: number
  ): Promise<Result<void>> {
    const resolved = await UsersService.getClientUser(clientId, id);
    if (!resolved.isSuccess) {
      return resolved;
    }
    const target = resolved.value;

    if (target.id === actorId) {
      return Result.fail(
        UserErrors.CannotDeleteSelf,
        `user ${actorId} attempted to delete itself`
      );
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

  private static async getClientUser(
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

  private static async assertUsernameAvailable(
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

  private static async applyUserUpdate(
    current: User,
    input: UpdateUserInput,
    onMissing: AppError
  ): Promise<Result<UserProfile>> {
    const patch: UpdateUserPatch = {};

    if (input.username !== undefined && input.username !== current.username) {
      const available = await UsersService.assertUsernameAvailable(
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
}
