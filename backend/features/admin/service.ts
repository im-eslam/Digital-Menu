import { eq } from "drizzle-orm";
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
  static async getClientByPath(path: string): Promise<ClientRow | null> {
    const [row] = await db.select().from(clients).where(eq(clients.path, path));

    return row ?? null;
  }

  static async getById(id: number): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(admins)
      .where(eq(admins.id, id))
      .limit(1);

    return row ?? null;
  }

  static async getByUsername(username: string): Promise<AdminRow[]> {
    return db.select().from(admins).where(eq(admins.username, username));
  }

  static async updateById(
    id: number,
    patch: Partial<Pick<AdminRow, "username" | "language" | "passwordHash">>
  ): Promise<AdminRow | null> {
    const [row] = await db
      .update(admins)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(admins.id, id))
      .returning();

    return row ?? null;
  }
}

function toProfile(row: AdminRow): AdminProfile {
  return {
    id: row.id,
    username: row.username,
    language: row.language,
  };
}

async function matchLoginAdmin(
  candidates: AdminRow[],
  clientId: string | null,
  password: string
): Promise<AdminRow | null> {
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

export class AdminService {
  static async authenticate(
    authorizationHeader: string | undefined,
    clientPath: string
  ): Promise<Result<AdminRow>> {
    const token = await authenticateToken(authorizationHeader);
    if (!token.ok) {
      return fail(
        token.reason === "expired"
          ? AdminErrors.TokenExpired
          : AdminErrors.Unauthorized,
        token.cause
      );
    }

    const admin = await AdminRepository.getById(token.adminId);
    if (!admin || admin.clientId !== token.clientId) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${token.adminId} (clientId=${token.clientId ?? "null"}) not found or deleted`
      );
    }

    if (admin.isMaster) {
      return ok(admin);
    }

    const client = await AdminRepository.getClientByPath(clientPath);
    if (!client || client.id !== admin.clientId) {
      return fail(
        AdminErrors.Unauthorized,
        `scope mismatch: token clientId=${admin.clientId} path=${clientPath} (resolved=${client?.id ?? "null"})`
      );
    }

    if (!client.isActive) {
      return fail(
        AdminErrors.ClientInactive,
        `client ${admin.clientId} inactive`
      );
    }

    return ok(admin);
  }

  static authorizePermission(admin: AdminRow, flag: number): Result {
    if (admin.isMaster) {
      return ok();
    }
    if ((admin.permissions & flag) !== flag) {
      return fail(
        AdminErrors.InsufficientPermissions,
        `admin ${admin.id} (clientId=${admin.clientId}, permissions=${admin.permissions}) lacks permission flag ${flag}`
      );
    }
    return ok();
  }

  static async login(
    clientPath: string,
    input: LoginInput
  ): Promise<Result<AdminLoginResponse>> {
    const candidates = await AdminRepository.getByUsername(input.username);
    const hasTenantCandidate = candidates.some((row) => !row.isMaster);

    const client = hasTenantCandidate
      ? await AdminRepository.getClientByPath(clientPath)
      : null;
      
    const admin = await matchLoginAdmin(
      candidates,
      client?.id ?? null,
      input.password
    );

    if (!admin) {
      return fail(
        AdminErrors.InvalidCredentials,
        `login failed for username=${input.username} clientPath=${clientPath} (${
          candidates.length > 0 ? "password mismatch" : "no matching admin"
        })`
      );
    }

    if (!admin.isMaster && !client?.isActive) {
      return fail(
        AdminErrors.ClientInactive,
        `client ${admin.clientId} inactive`
      );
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
    }

    const updated = await AdminRepository.updateById(current.id, {
      username: usernameChanged ? input.username : undefined,
      language: languageChanged ? input.language : undefined,
      passwordHash: passwordChanged
        ? await hashPassword(input.newPassword!)
        : undefined,
    });

    if (!updated) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${current.id} (clientId=${current.clientId ?? "null"}) vanished before update`
      );
    }

    return ok(toProfile(updated));
  }
}
