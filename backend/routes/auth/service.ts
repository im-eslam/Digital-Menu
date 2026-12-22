import { Result } from "../../common/returns.ts";
import { verifyPassword } from "../../lib/password.ts";
import {
  authenticateToken,
  issueToken,
  type TokenPayload,
} from "../../lib/token.ts";
import { ClientRepository, type Client } from "../../repositories/clients.ts";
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

function resolveMasterContext(
  user: User,
  client: Client | null,
  clientPath: string,
  requireClient: boolean | undefined
): Result<AuthContextNullable> {
  if (!client) {
    if (requireClient === false) {
      return Result.ok({ user, clientId: null });
    }

    return Result.fail(AuthErrors.ClientNotFound, `clientPath=${clientPath}`);
  }

  return Result.ok({ user, clientId: client.id });
}

function resolveTenantContext(
  user: User,
  token: TokenPayload,
  client: Client | null,
  clientPath: string
): Result<AuthContext> {
  if (user.clientId !== token.clientId) {
    return Result.fail(
      AuthErrors.Unauthorized,
      `scope mismatch: user ${user.id} clientId=${user.clientId} token clientId=${token.clientId ?? "null"}`
    );
  }
  if (!client || client.id !== user.clientId) {
    return Result.fail(
      AuthErrors.Unauthorized,
      `scope mismatch: token clientId=${user.clientId} path=${clientPath} (resolved=${client?.id ?? "null"})`
    );
  }

  if (!client.isActive) {
    return Result.fail(
      AuthErrors.ClientInactive,
      `client ${user.clientId} inactive`
    );
  }

  return Result.ok({ user, clientId: client.id });
}

async function findLoginCandidate(
  client: Client | null,
  master: User | null,
  username: string
): Promise<User | null> {
  if (master !== null && master.username === username) {
    return master;
  }
  if (client !== null) {
    return UserRepository.getByUsername(username, client.id);
  }
  return null;
}

async function verifyLoginCredentials(
  candidate: User | null,
  input: LoginInput,
  clientPath: string
): Promise<Result<User>> {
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

  return Result.ok(candidate);
}

function assertClientActiveForLogin(
  candidate: User,
  client: Client | null
): Result<void> {
  if (!candidate.isMaster && !client?.isActive) {
    return Result.fail(
      AuthErrors.ClientInactive,
      `client ${candidate.clientId} inactive`
    );
  }

  return Result.ok();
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

    return user.value.isMaster
      ? resolveMasterContext(
          user.value,
          client,
          clientPath,
          options?.requireClient
        )
      : resolveTenantContext(user.value, token.value, client, clientPath);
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

    const candidate = await findLoginCandidate(client, master, input.username);
    const verified = await verifyLoginCredentials(candidate, input, clientPath);
    if (!verified.isSuccess) {
      return verified;
    }

    const activeCheck = assertClientActiveForLogin(verified.value, client);
    if (!activeCheck.isSuccess) {
      return activeCheck;
    }

    const token = await issueToken(verified.value.id, verified.value.clientId);
    return Result.ok({ token, user: toProfile(verified.value) });
  }
}
