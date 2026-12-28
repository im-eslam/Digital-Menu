import { Result } from "../../common/returns.ts";
import { verifyPassword } from "../../lib/password.ts";
import {
  authenticateToken,
  issueToken,
  type TokenPayload,
} from "../../lib/token.ts";
import type { User } from "../../models/users.ts";
import { ClientRepository } from "../../repositories/clients.ts";
import { UserRepository } from "../../repositories/users.ts";
import { toUser } from "../users/dtos/user-read-dto.ts";
import type { UserLoginResponse } from "./dtos/auth-read-dto.ts";
import type { LoginInput } from "./dtos/auth-write-dto.ts";
import { AuthErrors } from "./errors.ts";

export type AuthContext = { user: User; clientId: string };
export type AuthContextNullable = { user: User; clientId: string | null };

function hasPermissions(user: User, required: number): boolean {
  return user.isMaster || (user.permissions & required) === required;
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

    const tenantCandidate =
      client !== null
        ? await UserRepository.getByUsername(client.id, input.username)
        : null;
    const masterCandidate =
      master !== null && master.username === input.username ? master : null;

    const [tenantMatches, masterMatches] = await Promise.all([
      verifyPassword(input.password, tenantCandidate?.passwordHash ?? null),
      verifyPassword(input.password, masterCandidate?.passwordHash ?? null),
    ]);

    let candidate: User | null = null;
    if (tenantCandidate && tenantMatches) {
      candidate = tenantCandidate;
    } else if (masterCandidate && masterMatches) {
      candidate = masterCandidate;
    }

    if (!candidate) {
      return Result.fail(
        AuthErrors.InvalidCredentials,
        `login failed for username=${input.username} clientPath=${clientPath} (${
          tenantCandidate || masterCandidate
            ? "password mismatch"
            : "no matching user"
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
    return Result.ok({ token, user: toUser(candidate) });
  }
}
