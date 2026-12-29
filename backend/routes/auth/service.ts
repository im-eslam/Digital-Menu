import { Result } from "../../common/returns.ts";
import { verifyPassword } from "../../lib/password.ts";
import { authenticateToken, issueToken } from "../../lib/token.ts";
import type { Client } from "../../models/clients.ts";
import type { User } from "../../models/users.ts";
import { ClientRepository } from "../../repositories/clients.ts";
import { UserRepository } from "../../repositories/users.ts";
import { toUser } from "../users/dtos/user-read-dto.ts";
import type { UserLoginResponse } from "./dtos/auth-read-dto.ts";
import type { LoginInput } from "./dtos/auth-write-dto.ts";
import { AuthErrors } from "./errors.ts";

type LoginCandidate =
  | { kind: "master"; user: User }
  | { kind: "tenant"; user: User; client: Client }
  | { kind: "none" };

export class AuthService {
  static async login(
    clientPath: string,
    input: LoginInput
  ): Promise<Result<UserLoginResponse>> {
    const [client, master] = await Promise.all([
      ClientRepository.getByPath(clientPath),
      UserRepository.getMaster(),
    ]);
    const candidate = await AuthService.resolveLoginCandidate(
      client,
      master,
      input.username
    );

    const passwordMatches = await verifyPassword(
      input.password,
      candidate.kind === "none" ? null : candidate.user.passwordHash
    );
    if (candidate.kind === "none" || !passwordMatches) {
      return Result.fail(
        AuthErrors.InvalidCredentials,
        `login failed for username=${input.username} clientPath=${clientPath} (${
          candidate.kind === "none" ? "no matching user" : "password mismatch"
        })`
      );
    }

    if (candidate.kind === "tenant" && !candidate.client.isActive) {
      return Result.fail(
        AuthErrors.ClientInactive,
        `client ${candidate.client.id} inactive`
      );
    }

    const token = await issueToken(candidate.user.id, candidate.user.clientId);
    return Result.ok({ token, user: toUser(candidate.user) });
  }

  static async authenticateForClient(
    authorizationHeader: string | undefined,
    clientPath: string
  ): Promise<Result<{ user: User; clientId: string }>> {
    const [userResult, client] = await Promise.all([
      AuthService.loadAuthenticatedUser(authorizationHeader),
      ClientRepository.getByPath(clientPath),
    ]);
    if (!userResult.isSuccess) return userResult;

    const user = userResult.value;
    if (user.isMaster) {
      if (!client) {
        return Result.fail(
          AuthErrors.ClientNotFound,
          `clientPath=${clientPath}`
        );
      }
      return Result.ok({ user, clientId: client.id });
    }

    const clientResult = AuthService.verifyTenantAccess(
      user,
      client,
      clientPath
    );
    if (!clientResult.isSuccess) return clientResult;

    return Result.ok({ user, clientId: clientResult.value.id });
  }

  static async authenticateUser(
    authorizationHeader: string | undefined,
    clientPath: string
  ): Promise<Result<User>> {
    const [userResult, client] = await Promise.all([
      AuthService.loadAuthenticatedUser(authorizationHeader),
      ClientRepository.getByPath(clientPath),
    ]);
    if (!userResult.isSuccess) return userResult;

    const user = userResult.value;
    if (user.isMaster) {
      return Result.ok(user);
    }

    const clientResult = AuthService.verifyTenantAccess(
      user,
      client,
      clientPath
    );
    if (!clientResult.isSuccess) return clientResult;

    return Result.ok(user);
  }

  static authorizePermission(user: User, required: number): Result<void> {
    if (!AuthService.hasPermissions(user, required)) {
      return Result.fail(
        AuthErrors.InsufficientPermissions,
        `user ${user.id} (clientId=${user.clientId}, permissions=${user.permissions}) lacks permissions ${required}`
      );
    }

    return Result.ok();
  }

  private static hasPermissions(user: User, required: number): boolean {
    return user.isMaster || (user.permissions & required) === required;
  }

  private static async resolveLoginCandidate(
    client: Client | null,
    master: User | null,
    username: string
  ): Promise<LoginCandidate> {
    if (master !== null && master.username === username) {
      return { kind: "master", user: master };
    }

    if (client !== null) {
      const tenantUser = await UserRepository.getByUsername(
        client.id,
        username
      );
      if (tenantUser !== null) {
        return { kind: "tenant", user: tenantUser, client };
      }
    }

    return { kind: "none" };
  }

  private static async loadAuthenticatedUser(
    authorizationHeader: string | undefined
  ): Promise<Result<User>> {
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

    return Result.ok(user);
  }

  private static verifyTenantAccess(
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
}
