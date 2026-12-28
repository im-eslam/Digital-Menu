import { Result } from "../../common/returns.ts";
import { verifyPassword } from "../../lib/password.ts";
import {
  authenticateToken,
  issueToken,
  type TokenPayload,
} from "../../lib/token.ts";
import type { Client } from "../../models/clients.ts";
import type { User } from "../../models/users.ts";
import { ClientRepository } from "../../repositories/clients.ts";
import { UserRepository } from "../../repositories/users.ts";
import { toUser } from "../users/dtos/user-read-dto.ts";
import type { UserLoginResponse } from "./dtos/auth-read-dto.ts";
import type { LoginInput } from "./dtos/auth-write-dto.ts";
import { AuthErrors } from "./errors.ts";

function hasPermissions(user: User, required: number): boolean {
  return user.isMaster || (user.permissions & required) === required;
}

async function resolveTokenAndUser(
  authorizationHeader: string | undefined
): Promise<Result<{ token: TokenPayload; user: User }>> {
  const token = await authenticateToken(authorizationHeader);
  if (!token.isSuccess) {
    return Result.fail(
      token.error === "expired"
        ? AuthErrors.TokenExpired
        : AuthErrors.Unauthorized,
      token.cause
    );
  }

  const user = await UserRepository.getById(token.value.userId);
  if (!user) {
    return Result.fail(
      AuthErrors.Unauthorized,
      `user ${token.value.userId} not found or deleted`
    );
  }

  if (user.clientId !== token.value.clientId) {
    return Result.fail(
      AuthErrors.Unauthorized,
      `scope mismatch: user ${user.id} clientId=${user.clientId ?? "null"} token clientId=${token.value.clientId ?? "null"}`
    );
  }

  return Result.ok({ token: token.value, user });
}

function verifyTenantClient(
  user: User,
  client: Client | null,
  clientPath: string
): Result<Client> {
  if (!client || client.id !== user.clientId) {
    return Result.fail(
      AuthErrors.Unauthorized,
      `scope mismatch: user ${user.id} clientId=${user.clientId ?? "null"} path=${clientPath} (resolved=${client?.id ?? "null"})`
    );
  }

  if (!client.isActive) {
    return Result.fail(
      AuthErrors.ClientInactive,
      `client ${client.id} inactive`
    );
  }

  return Result.ok(client);
}

export class AuthService {
  static async login(
    clientPath: string,
    input: LoginInput
  ): Promise<Result<UserLoginResponse>> {
    const [client, master] = await Promise.all([
      ClientRepository.getByPath(clientPath),
      UserRepository.getMaster(),
    ]);
    const tenantUser = client
      ? await UserRepository.getByUsername(client.id, input.username)
      : null;

    const matchedMaster =
      master !== null && master.username === input.username ? master : null;
    const candidate = matchedMaster ?? tenantUser;

    const passwordValid = await verifyPassword(
      input.password,
      candidate?.passwordHash ?? null
    );
    
    if (!candidate || !passwordValid) {
      return Result.fail(
        AuthErrors.InvalidCredentials,
        `login failed for username=${input.username} clientPath=${clientPath} (${
          candidate ? "password mismatch" : "no matching user"
        })`
      );
    }

    if (!candidate.isMaster && (!client || !client.isActive)) {
      return Result.fail(
        AuthErrors.ClientInactive,
        `client ${candidate.clientId} inactive`
      );
    }

    const token = await issueToken(candidate.id, candidate.clientId);
    return Result.ok({ token, user: toUser(candidate) });
  }

  static async authenticate(
    authorizationHeader: string | undefined,
    clientPath: string
  ): Promise<Result<{ user: User; clientId: string }>> {
    const [resolved, client] = await Promise.all([
      resolveTokenAndUser(authorizationHeader),
      ClientRepository.getByPath(clientPath),
    ]);
    if (!resolved.isSuccess) return resolved;

    const { user } = resolved.value;

    if (user.isMaster) {
      if (!client) {
        return Result.fail(
          AuthErrors.ClientNotFound,
          `clientPath=${clientPath}`
        );
      }
      return Result.ok({ user, clientId: client.id });
    }

    const tenantClient = verifyTenantClient(user, client, clientPath);
    if (!tenantClient.isSuccess) return tenantClient;

    return Result.ok({ user, clientId: tenantClient.value.id });
  }

  static async authenticateUser(
    authorizationHeader: string | undefined,
    clientPath: string
  ): Promise<Result<User>> {
    const [resolved, client] = await Promise.all([
      resolveTokenAndUser(authorizationHeader),
      ClientRepository.getByPath(clientPath),
    ]);
    if (!resolved.isSuccess) return resolved;

    const { user } = resolved.value;
    if (user.isMaster) {
      return Result.ok(user);
    }

    const tenantClient = verifyTenantClient(user, client, clientPath);
    if (!tenantClient.isSuccess) return tenantClient;

    return Result.ok(user);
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
}
