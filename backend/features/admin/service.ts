import { and, DrizzleQueryError, eq, isNull } from "drizzle-orm";
import pg from "pg";
import { fail, ok, type Result } from "../../common/result.ts";
import { db } from "../../lib/db.ts";
import { admins, clients } from "../../schema/_index.ts";
import type {
  AdminLoginResponse,
  AdminProfile,
} from "./dtos/admin-read-dto.ts";
import type { LoginInput, UpdateAdminInput } from "./dtos/admin-write-dto.ts";
import { AdminErrors } from "./errors.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { issueToken, authenticateToken } from "./token.ts";

export type AdminRow = typeof admins.$inferSelect;
export type ClientRow = typeof clients.$inferSelect;

class AdminRepository {
  static async getClientById(clientId: string): Promise<ClientRow | null> {
    const [row] = await db
      .select()
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);

    return row ?? null;
  }

  static async getActiveById(id: number): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(admins)
      .where(and(eq(admins.id, id), isNull(admins.deletedAt)))
      .limit(1);

    return row ?? null;
  }

  static async getActiveByUsername(username: string): Promise<AdminRow[]> {
    return db
      .select()
      .from(admins)
      .where(and(eq(admins.username, username), isNull(admins.deletedAt)));
  }

  static async updateById(
    id: number,
    patch: Partial<Pick<AdminRow, "username" | "language" | "passwordHash">>
  ): Promise<AdminRow | "conflict" | null> {
    try {
      const [row] = await db
        .update(admins)
        .set({ ...patch, updatedAt: new Date() })
        .where(and(eq(admins.id, id), isNull(admins.deletedAt)))
        .returning();

      return row ?? null;
    } catch (error) {
      if (AdminRepository.isUniqueViolation(error)) {
        return "conflict";
      }
      throw error;
    }
  }

  private static isUniqueViolation(error: unknown): boolean {
    const PG_UNIQUE_VIOLATION = "23505";
    const pgError = error instanceof DrizzleQueryError ? error.cause : error;
    return (
      pgError instanceof pg.DatabaseError &&
      pgError.code === PG_UNIQUE_VIOLATION
    );
  }
}

function adminMatchesTokenScope(
  admin: AdminRow,
  tokenClientId: string | null
): boolean {
  return admin.clientId === tokenClientId;
}

function selectAuthenticatedAdmin(
  tenant: AdminRow | null,
  tenantMatches: boolean,
  master: AdminRow | null,
  masterMatches: boolean
): AdminRow | null {
  if (tenantMatches) return tenant;
  if (masterMatches) return master;
  return null;
}

function isMaster(admin: AdminRow): boolean {
  return admin.clientId === null;
}

function toProfile(row: AdminRow): AdminProfile {
  return {
    id: row.id,
    username: row.username,
    language: row.language,
  };
}

async function verifyClient(clientId: string): Promise<Result<void>> {
  const client = await AdminRepository.getClientById(clientId);
  if (!client) {
    return fail(AdminErrors.ClientNotFound, `client ${clientId} not found`);
  }
  if (!client.isActive) {
    return fail(AdminErrors.ClientInactive, `client ${clientId} inactive`);
  }
  return ok();
}

export class AdminService {
  static async authenticate(
    authorizationHeader: string | undefined,
    clientId: string
  ): Promise<Result<AdminRow>> {
    const token = await authenticateToken(authorizationHeader, clientId);
    if (!token.ok) {
      return fail(
        token.reason === "expired"
          ? AdminErrors.TokenExpired
          : AdminErrors.Unauthorized,
        token.cause
      );
    }

    const admin = await AdminRepository.getActiveById(token.adminId);
    
    if (!admin || !adminMatchesTokenScope(admin, token.clientId)) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${token.adminId} (clientId=${token.clientId ?? "null"}) not found or deleted`
      );
    }

    if (!isMaster(admin)) {
      const clientCheck = await verifyClient(admin.clientId!);
      if (!clientCheck.isSuccess) {
        return clientCheck;
      }
    }

    return ok(admin);
  }

  static async login(
    clientId: string,
    input: LoginInput
  ): Promise<Result<AdminLoginResponse>> {
    const candidates = await AdminRepository.getActiveByUsername(
      input.username
    );
    const tenant = candidates.find((row) => row.clientId === clientId) ?? null;
    const master = candidates.find((row) => isMaster(row)) ?? null;

    const tenantMatches = await verifyPassword(
      input.password,
      tenant?.passwordHash ?? null
    );
    const masterMatches = await verifyPassword(
      input.password,
      master?.passwordHash ?? null
    );
    const admin = selectAuthenticatedAdmin(
      tenant,
      tenantMatches,
      master,
      masterMatches
    );

    if (!admin) {
      return fail(
        AdminErrors.InvalidCredentials,
        `login failed for username=${input.username} clientId=${clientId} (${
          candidates.length > 0 ? "password mismatch" : "no matching admin"
        })`
      );
    }

    if (!isMaster(admin)) {
      const clientCheck = await verifyClient(admin.clientId!);
      if (!clientCheck.isSuccess) {
        return clientCheck;
      }
    }

    const token = await issueToken(admin.id, admin.clientId);
    return ok({ token, admin: toProfile(admin) });
  }

  static getProfile(admin: AdminRow): Result<AdminProfile> {
    return ok(toProfile(admin));
  }

  static async updateProfile(
    current: AdminRow,
    input: UpdateAdminInput
  ): Promise<Result<AdminProfile>> {
    const usernameChanged =
      input.username !== undefined && input.username !== current.username;
    const languageChanged =
      input.language !== undefined && input.language !== current.language;
    const passwordChanged = input.newPassword !== undefined;
    if (!usernameChanged && !languageChanged && !passwordChanged) {
      return ok(toProfile(current));
    }

    const nextUsername = input.username ?? current.username;

    if (passwordChanged) {
      const currentPasswordMatches = await verifyPassword(
        input.currentPassword ?? "",
        current.passwordHash
      );
      if (!currentPasswordMatches) {
        return fail(
          AdminErrors.InvalidCurrentPassword,
          `invalid currentPassword for admin ${current.id} (clientId=${current.clientId ?? "null"})`
        );
      }

      if (input.newPassword!.toLowerCase() === nextUsername.toLowerCase()) {
        return fail(
          AdminErrors.PasswordSameAsUsername,
          `newPassword matches username for admin ${current.id}`
        );
      }
    } else if (
      usernameChanged &&
      (await verifyPassword(nextUsername, current.passwordHash))
    ) {
      return fail(
        AdminErrors.PasswordSameAsUsername,
        `username matches current password for admin ${current.id}`
      );
    }

    const updated = await AdminRepository.updateById(current.id, {
      username: usernameChanged ? input.username : undefined,
      language: languageChanged ? input.language : undefined,
      passwordHash: passwordChanged
        ? await hashPassword(input.newPassword!)
        : undefined,
    });

    if (updated === "conflict") {
      return fail(
        AdminErrors.UsernameTaken,
        `username "${input.username}" already taken in client "${current.clientId}"`
      );
    }
    if (!updated) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${current.id} (clientId=${current.clientId ?? "null"}) vanished before update`
      );
    }

    return ok(toProfile(updated));
  }
}
