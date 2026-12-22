import { Result } from "../../common/returns.ts";
import { verifyPassword } from "../../lib/password.ts";
import {
  authenticateToken,
  issueToken,
  type TokenPayload,
} from "../../lib/token.ts";
import { ClientRepository } from "../../repositories/clients.ts";
import { UserRepository, type User } from "../../repositories/users.ts";
import type { UserProfile } from "../users/dtos/user-read-dto.ts";
import type { UserLoginResponse } from "./dtos/auth-read-dto.ts";
import type { LoginInput } from "./dtos/auth-write-dto.ts";
import { AuthErrors } from "./errors.ts";

export type AuthContext = { user: User; clientId: string };
export type AuthContextNullable = { user: User; clientId: string | null };

function hasPermissions(user: User, required: number): boolean {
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

async function decodeToken(
  authorizationHeader: string | undefined
): Promise<Result<TokenPayload>> {
  const token = await authenticateToken(authorizationHeader);
  if (!token.isSuccess) {
    return Result.fail(
      token.error === "expired"
        ? AuthErrors.TokenExpired
        : AuthErrors.Unauthorized,
      token.cause
    );
  }

  return Result.ok(token.value);
}

async function loadTokenUser(userId: number): Promise<Result<User>> {
  const user = await UserRepository.getById(userId);
  if (!user) {
    return Result.fail(
      AuthErrors.Unauthorized,
      `user ${userId} not found or deleted`
    );
  }

  return Result.ok(user);
}

export class AuthService {
  static async authenticate(
    authorizationHeader: string | undefined,
    clientPath: string,
    options?: { requireClient?: true }
  ): Promise<Result<AuthContext>>;
  static async authenticate(
    authorizationHeader: string | undefined,
    clientPath: string,
    options: { requireClient: false }
  ): Promise<Result<AuthContextNullable>>;
  static async authenticate(
    authorizationHeader: string | undefined,
    clientPath: string,
    options?: { requireClient?: boolean }
  ): Promise<Result<AuthContextNullable>> {
    const token = await decodeToken(authorizationHeader);
    if (!token.isSuccess) {
      return token;
    }

    const [user, client] = await Promise.all([
      loadTokenUser(token.value.userId),
      ClientRepository.getByPath(clientPath),
    ]);
    if (!user.isSuccess) {
      return user;
    }

    if (user.value.isMaster) {
      if (!client) {
        if (options?.requireClient === false) {
          return Result.ok({ user: user.value, clientId: null });
        }

        return Result.fail(
          AuthErrors.ClientNotFound,
          `clientPath=${clientPath}`
        );
      }

      return Result.ok({ user: user.value, clientId: client.id });
    }

    if (user.value.clientId !== token.value.clientId) {
      return Result.fail(
        AuthErrors.Unauthorized,
        `scope mismatch: user ${user.value.id} clientId=${user.value.clientId} token clientId=${token.value.clientId ?? "null"}`
      );
    }
    if (!client || client.id !== user.value.clientId) {
      return Result.fail(
        AuthErrors.Unauthorized,
        `scope mismatch: token clientId=${user.value.clientId} path=${clientPath} (resolved=${client?.id ?? "null"})`
      );
    }
    
    if (!client.isActive) {
      return Result.fail(
        AuthErrors.ClientInactive,
        `client ${user.value.clientId} inactive`
      );
    }

    return Result.ok({ user: user.value, clientId: client.id });
  }

  static authorizePermission(user: User, required: number): Result<void> {
    if (!hasPermissions(user, required)) {
      return Result.fail(
        AuthErrors.InsufficientPermissions,
        `user ${user.id} (clientId=${user.clientId}, permissions=${user.permissions}) lacks permissions ${required}`
      );
    }

    return Result.ok();
  }

  static async login(
    clientPath: string,
    input: LoginInput
  ): Promise<Result<UserLoginResponse>> {
    const [client, master] = await Promise.all([
      ClientRepository.getByPath(clientPath),
      UserRepository.getMaster(),
    ]);

    let candidate: User | null = null;
    if (master !== null && master.username === input.username) {
      candidate = master;
    } else if (client !== null) {
      candidate = await UserRepository.getByUsername(input.username, client.id);
    }

    const passwordMatches = await verifyPassword(
      input.password,
      candidate?.passwordHash ?? null
    );

    if (!candidate || !passwordMatches) {
      return Result.fail(
        AuthErrors.InvalidCredentials,
        `login failed for username=${input.username} clientPath=${clientPath} (${
          candidate ? "password mismatch" : "no matching user"
        })`
      );
    }

    if (!candidate.isMaster && !client?.isActive) {
      return Result.fail(
        AuthErrors.ClientInactive,
        `client ${candidate.clientId} inactive`
      );
    }

    const token = await issueToken(candidate.id, candidate.clientId);
    return Result.ok({ token, user: toProfile(candidate) });
  }
}
