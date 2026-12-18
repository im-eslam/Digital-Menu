import { and, asc, eq } from "drizzle-orm";
import { fail, ok, type Result } from "../../common/result.ts";
import { db } from "../../lib/db.ts";
import { clients, users } from "../../schema/_index.ts";
import type { UserLoginResponse, UserProfile } from "./dtos/user-read-dto.ts";
import type {
  CreateUserInput,
  LoginInput,
  UpdateProfileInput,
  UpdateUserInput,
} from "./dtos/user-write-dto.ts";
import { UserErrors } from "./errors.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { authenticateToken, issueToken } from "./token.ts";

export type UserRow = typeof users.$inferSelect;
export type ClientRow = typeof clients.$inferSelect;

class UserRepository {
  static async getClientByPath(path: string): Promise<ClientRow | null> {
    const [row] = await db.select().from(clients).where(eq(clients.path, path));

    return row ?? null;
  }

  static async getById(id: number): Promise<UserRow | null> {
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    return row ?? null;
  }

  static async getByUsername(username: string): Promise<UserRow[]> {
    return db.select().from(users).where(eq(users.username, username));
  }

  static async getByClientAndUsername(
    clientId: string,
    username: string
  ): Promise<UserRow | null> {
    const [row] = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.clientId, clientId),
          eq(users.username, username),
          eq(users.isMaster, false)
        )
      )
      .limit(1);

    return row ?? null;
  }

  static async listByClient(clientId: string): Promise<UserRow[]> {
    return db
      .select()
      .from(users)
      .where(and(eq(users.clientId, clientId), eq(users.isMaster, false)))
      .orderBy(asc(users.username), asc(users.id));
  }

  static async getTenantById(
    clientId: string,
    id: number
  ): Promise<UserRow | null> {
    const [row] = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.clientId, clientId),
          eq(users.id, id),
          eq(users.isMaster, false)
        )
      )
      .limit(1);

    return row ?? null;
  }

  static async insertTenant(values: {
    clientId: string;
    username: string;
    passwordHash: string;
    language: string;
    permissions: number;
  }): Promise<UserRow> {
    const [row] = await db
      .insert(users)
      .values({ ...values, isMaster: false })
      .returning();

    return row;
  }

  static async updateById(
    id: number,
    patch: Partial<
      Pick<UserRow, "username" | "language" | "passwordHash" | "permissions">
    >
  ): Promise<UserRow | null> {
    const [row] = await db
      .update(users)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();

    return row ?? null;
  }

  static async deleteTenantById(
    clientId: string,
    id: number
  ): Promise<boolean> {
    const rows = await db
      .delete(users)
      .where(
        and(
          eq(users.clientId, clientId),
          eq(users.id, id),
          eq(users.isMaster, false)
        )
      )
      .returning({ id: users.id });

    return rows.length > 0;
  }
}

function hasAllPermissions(actor: UserRow, required: number): boolean {
  return actor.isMaster || (actor.permissions & required) === required;
}

function toProfile(row: UserRow): UserProfile {
  return {
    id: row.id,
    username: row.username,
    language: row.language,
    isMaster: row.isMaster,
    permissions: row.permissions,
  };
}

async function matchLoginUser(
  candidates: UserRow[],
  clientId: string | null,
  password: string
): Promise<UserRow | null> {
  const tenant =
    clientId !== null
      ? (candidates.find((row) => row.clientId === clientId) ?? null)
      : null;
  const master = candidates.find((row) => row.isMaster) ?? null;

  const [tenantMatches, masterMatches] = await Promise.all([
    verifyPassword(password, tenant?.passwordHash ?? null),
    verifyPassword(password, master?.passwordHash ?? null),
  ]);

  return tenantMatches ? tenant : masterMatches ? master : null;
}

export class UserService {
  private static async resolveTargetClientId(
    actor: UserRow,
    clientPath: string
  ): Promise<Result<string>> {
    if (!actor.isMaster) {
      if (actor.clientId === null) {
        return fail(
          UserErrors.Unauthorized,
          `tenant user ${actor.id} missing clientId`
        );
      }
      return ok(actor.clientId);
    }

    const client = await UserRepository.getClientByPath(clientPath);
    if (!client) {
      return fail(UserErrors.ClientNotFound, `clientPath=${clientPath}`);
    }

    return ok(client.id);
  }

  private static async assertUsernameAvailable(
    clientId: string,
    username: string
  ): Promise<Result> {
    const existing = await UserRepository.getByClientAndUsername(
      clientId,
      username
    );
    if (existing) {
      return fail(
        UserErrors.UsernameTaken,
        `username=${username} already exists for clientId=${clientId}`
      );
    }

    return ok();
  }

  static async authenticate(
    authorizationHeader: string | undefined,
    clientPath: string
  ): Promise<Result<UserRow>> {
    const token = await authenticateToken(authorizationHeader);
    if (!token.ok) {
      return fail(
        token.reason === "expired"
          ? UserErrors.TokenExpired
          : UserErrors.Unauthorized,
        token.cause
      );
    }

    const user = await UserRepository.getById(token.userId);
    if (!user || user.clientId !== token.clientId) {
      return fail(
        UserErrors.Unauthorized,
        `user ${token.userId} (clientId=${token.clientId ?? "null"}) not found or deleted`
      );
    }

    if (user.isMaster) {
      return ok(user);
    }

    const client = await UserRepository.getClientByPath(clientPath);
    if (!client || client.id !== user.clientId) {
      return fail(
        UserErrors.Unauthorized,
        `scope mismatch: token clientId=${user.clientId} path=${clientPath} (resolved=${client?.id ?? "null"})`
      );
    }

    if (!client.isActive) {
      return fail(
        UserErrors.ClientInactive,
        `client ${user.clientId} inactive`
      );
    }

    return ok(user);
  }

  static authorizePermission(user: UserRow, flag: number): Result {
    if (!hasAllPermissions(user, flag)) {
      return fail(
        UserErrors.InsufficientPermissions,
        `user ${user.id} (clientId=${user.clientId}, permissions=${user.permissions}) lacks permission flag ${flag}`
      );
    }

    return ok();
  }

  static async login(
    clientPath: string,
    input: LoginInput
  ): Promise<Result<UserLoginResponse>> {
    const candidates = await UserRepository.getByUsername(input.username);
    const hasTenantCandidate = candidates.some((row) => !row.isMaster);

    const client = hasTenantCandidate
      ? await UserRepository.getClientByPath(clientPath)
      : null;

    const user = await matchLoginUser(
      candidates,
      client?.id ?? null,
      input.password
    );

    if (!user) {
      return fail(
        UserErrors.InvalidCredentials,
        `login failed for username=${input.username} clientPath=${clientPath} (${
          candidates.length > 0 ? "password mismatch" : "no matching user"
        })`
      );
    }

    if (!user.isMaster && !client?.isActive) {
      return fail(
        UserErrors.ClientInactive,
        `client ${user.clientId} inactive`
      );
    }

    const token = await issueToken(user.id, user.clientId);
    return ok({ token, user: toProfile(user) });
  }

  static getProfile(user: UserRow): Result<UserProfile> {
    return ok(toProfile(user));
  }

  static async updateProfile(
    current: UserRow,
    input: UpdateProfileInput
  ): Promise<Result<UserProfile>> {
    const usernameChanged =
      input.username !== undefined && input.username !== current.username;
    const languageChanged =
      input.language !== undefined && input.language !== current.language;
    const passwordChanged = input.newPassword !== undefined;
    if (!usernameChanged && !languageChanged && !passwordChanged) {
      return ok(toProfile(current));
    }

    if (passwordChanged) {
      const currentPasswordMatches = await verifyPassword(
        input.currentPassword ?? "",
        current.passwordHash
      );
      if (!currentPasswordMatches) {
        return fail(
          UserErrors.InvalidCurrentPassword,
          `invalid currentPassword for user ${current.id} (clientId=${current.clientId ?? "null"})`
        );
      }
    }

    if (usernameChanged && !current.isMaster && current.clientId !== null) {
      const available = await UserService.assertUsernameAvailable(
        current.clientId,
        input.username!
      );
      if (!available.isSuccess) {
        return available;
      }
    }

    const updated = await UserRepository.updateById(current.id, {
      username: usernameChanged ? input.username : undefined,
      language: languageChanged ? input.language : undefined,
      passwordHash: passwordChanged
        ? await hashPassword(input.newPassword!)
        : undefined,
    });

    if (!updated) {
      return fail(
        UserErrors.Unauthorized,
        `user ${current.id} (clientId=${current.clientId ?? "null"}) vanished before update`
      );
    }

    return ok(toProfile(updated));
  }

  static async listUsers(
    actor: UserRow,
    clientPath: string
  ): Promise<Result<UserProfile[]>> {
    const clientId = await UserService.resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    const rows = await UserRepository.listByClient(clientId.value);
    return ok(rows.map(toProfile));
  }

  static async getUserById(
    actor: UserRow,
    clientPath: string,
    id: number
  ): Promise<Result<UserProfile>> {
    const clientId = await UserService.resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    const target = await UserRepository.getTenantById(clientId.value, id);
    if (!target) {
      return fail(
        UserErrors.UserNotFound,
        `user ${id} not found for clientId=${clientId.value}`
      );
    }

    return ok(toProfile(target));
  }

  static async createUser(
    actor: UserRow,
    clientPath: string,
    input: CreateUserInput
  ): Promise<Result<UserProfile>> {
    const clientId = await UserService.resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    if (!hasAllPermissions(actor, input.permissions)) {
      return fail(
        UserErrors.PermissionEscalation,
        `user ${actor.id} (permissions=${actor.permissions}) cannot grant permissions=${input.permissions}`
      );
    }

    const available = await UserService.assertUsernameAvailable(
      clientId.value,
      input.username
    );
    if (!available.isSuccess) {
      return available;
    }

    const passwordHash = await hashPassword(input.password);
    const created = await UserRepository.insertTenant({
      clientId: clientId.value,
      username: input.username,
      passwordHash,
      language: input.language,
      permissions: input.permissions,
    });

    return ok(toProfile(created));
  }

  static async updateUser(
    actor: UserRow,
    clientPath: string,
    id: number,
    input: UpdateUserInput
  ): Promise<Result<UserProfile>> {
    const clientId = await UserService.resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    const target = await UserRepository.getTenantById(clientId.value, id);
    if (!target) {
      return fail(
        UserErrors.UserNotFound,
        `user ${id} not found for clientId=${clientId.value}`
      );
    }

    if (!hasAllPermissions(actor, target.permissions)) {
      return fail(
        UserErrors.PermissionEscalation,
        `user ${actor.id} (permissions=${actor.permissions}) cannot modify user ${target.id} (permissions=${target.permissions})`
      );
    }

    if (
      input.permissions !== undefined &&
      !hasAllPermissions(actor, input.permissions)
    ) {
      return fail(
        UserErrors.PermissionEscalation,
        `user ${actor.id} (permissions=${actor.permissions}) cannot grant permissions=${input.permissions}`
      );
    }

    const usernameChanged =
      input.username !== undefined && input.username !== target.username;
    const languageChanged =
      input.language !== undefined && input.language !== target.language;
    const permissionsChanged =
      input.permissions !== undefined &&
      input.permissions !== target.permissions;
    const passwordChanged = input.password !== undefined;

    if (
      !usernameChanged &&
      !languageChanged &&
      !permissionsChanged &&
      !passwordChanged
    ) {
      return ok(toProfile(target));
    }

    if (usernameChanged) {
      const available = await UserService.assertUsernameAvailable(
        clientId.value,
        input.username!
      );
      if (!available.isSuccess) {
        return available;
      }
    }

    const updated = await UserRepository.updateById(target.id, {
      username: usernameChanged ? input.username : undefined,
      language: languageChanged ? input.language : undefined,
      permissions: permissionsChanged ? input.permissions : undefined,
      passwordHash: passwordChanged
        ? await hashPassword(input.password!)
        : undefined,
    });

    if (!updated) {
      return fail(
        UserErrors.UserNotFound,
        `user ${target.id} vanished before update for clientId=${clientId.value}`
      );
    }

    return ok(toProfile(updated));
  }

  static async deleteUser(
    actor: UserRow,
    clientPath: string,
    id: number
  ): Promise<Result> {
    const clientId = await UserService.resolveTargetClientId(actor, clientPath);
    if (!clientId.isSuccess) {
      return clientId;
    }

    const target = await UserRepository.getTenantById(clientId.value, id);
    if (!target) {
      return fail(
        UserErrors.UserNotFound,
        `user ${id} not found for clientId=${clientId.value}`
      );
    }

    if (target.id === actor.id) {
      return fail(
        UserErrors.CannotDeleteSelf,
        `user ${actor.id} attempted to delete itself`
      );
    }

    if (!hasAllPermissions(actor, target.permissions)) {
      return fail(
        UserErrors.PermissionEscalation,
        `user ${actor.id} (permissions=${actor.permissions}) cannot delete user ${target.id} (permissions=${target.permissions})`
      );
    }

    const deleted = await UserRepository.deleteTenantById(
      clientId.value,
      target.id
    );
    if (!deleted) {
      return fail(
        UserErrors.UserNotFound,
        `user ${target.id} vanished before delete for clientId=${clientId.value}`
      );
    }

    return ok();
  }
}
