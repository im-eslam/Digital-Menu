import { compare, hash, hashSync } from "bcryptjs";
import { and, eq, isNull } from "drizzle-orm";
import { sign, verify } from "hono/jwt";
import { JwtTokenExpired } from "hono/utils/jwt/types";
import { z } from "zod";
import { fail, ok, type Result } from "../../common/results.ts";
import { db } from "../../db.ts";
import { adminUsers, CLIENT_LIMITS, clients } from "../../schema/_index.ts";
import { env } from "../../util/env.ts";
import type {
  AdminLoginResponse,
  AdminProfile,
} from "./dtos/admin-read-dto.ts";
import type { LoginInput, UpdateAdminInput } from "./dtos/admin-write-dto.ts";
import { AdminErrors } from "./errors.ts";

type AdminRow = typeof adminUsers.$inferSelect;

class AdminRepository {
  static async isClientActive(clientId: string): Promise<boolean> {
    const [row] = await db
      .select({ isActive: clients.isActive })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);

    return row?.isActive ?? false;
  }

  static async findActiveById(id: number): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(and(eq(adminUsers.id, id), isNull(adminUsers.deletedAt)))
      .limit(1);

    return row ?? null;
  }

  static async findActiveByClientAndUsername(
    clientId: string,
    username: string
  ): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(
        and(
          eq(adminUsers.clientId, clientId),
          eq(adminUsers.username, username),
          isNull(adminUsers.deletedAt)
        )
      )
      .limit(1);

    return row ?? null;
  }

  static async getActiveMaster(): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(and(isNull(adminUsers.clientId), isNull(adminUsers.deletedAt)))
      .limit(1);

    return row ?? null;
  }

  static async updateActiveById(
    id: number,
    patch: Partial<Pick<AdminRow, "username" | "language" | "passwordHash">>
  ): Promise<AdminRow | null> {
    const [row] = await db
      .update(adminUsers)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(adminUsers.id, id), isNull(adminUsers.deletedAt)))
      .returning();

    return row ?? null;
  }
}

class AdminToken {
  private static readonly TOKEN_TTL_SECONDS = 2 * 60 * 60;
  private static readonly tokenPayloadSchema = z.object({
    adminId: z.number().int().min(1),
    clientId: z.string().max(CLIENT_LIMITS.id.max).nullable(),
  });

  static async issue(
    adminId: number,
    clientId: string | null
  ): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return sign(
      {
        adminId,
        clientId,
        exp: now + AdminToken.TOKEN_TTL_SECONDS,
      },
      env.jwtSecret,
      "HS256"
    );
  }

  static async authenticate(
    authorizationHeader: string | undefined,
    requestedClientId: string
  ): Promise<Result<{ adminId: number; clientId: string | null }>> {
    const token = AdminToken.extractBearerToken(authorizationHeader);
    if (!token) {
      return fail(
        AdminErrors.Unauthorized,
        "missing or malformed bearer token"
      );
    }

    let rawPayload: unknown;
    try {
      rawPayload = await verify(token, env.jwtSecret, "HS256");
    } catch (err) {
      return fail(
        err instanceof JwtTokenExpired
          ? AdminErrors.TokenExpired
          : AdminErrors.Unauthorized,
        err
      );
    }

    const parsed = AdminToken.tokenPayloadSchema.safeParse(rawPayload);
    if (
      !parsed.success ||
      (parsed.data.clientId !== null &&
        parsed.data.clientId !== requestedClientId)
    ) {
      return fail(
        AdminErrors.Unauthorized,
        parsed.success
          ? `scope mismatch: token clientId=${parsed.data.clientId} requested=${requestedClientId}`
          : parsed.error
      );
    }

    return ok(parsed.data);
  }

  private static extractBearerToken(
    authorizationHeader: string | undefined
  ): string | null {
    const parts = authorizationHeader?.trim().split(/\s+/);
    if (parts?.length !== 2 || parts[0].toLowerCase() !== "bearer") {
      return null;
    }
    return parts[1];
  }
}

export class PasswordHasher {
  private static readonly DUMMY_HASH = hashSync("timing-guard-placeholder", 10);

  static async hash(password: string): Promise<string> {
    return hash(password, 10);
  }

  static async verify(
    password: string,
    stored: string | null
  ): Promise<boolean> {
    if (!stored) {
      await compare(password, PasswordHasher.DUMMY_HASH);
      return false;
    }
    return compare(password, stored);
  }
}

export class AdminService {
  static async authenticate(
    authorizationHeader: string | undefined,
    clientSlug: string
  ): Promise<Result<{ adminId: number; clientId: string | null }>> {
    const claims = await AdminToken.authenticate(
      authorizationHeader,
      clientSlug
    );
    if (!claims.isSuccess) {
      return claims;
    }

    const { adminId, clientId } = claims.value;
    const admin = await AdminRepository.findActiveById(adminId);
    if (!admin || admin.clientId !== clientId) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${adminId} (clientId=${clientId ?? "null"}) not found or deleted`
      );
    }

    if (
      admin.clientId !== null &&
      !(await AdminRepository.isClientActive(admin.clientId))
    ) {
      return fail(
        AdminErrors.ClientInactive,
        `client ${admin.clientId} inactive`
      );
    }

    return ok({ adminId: admin.id, clientId: admin.clientId });
  }

  static async login(
    clientSlug: string,
    input: LoginInput
  ): Promise<Result<AdminLoginResponse>> {
    let admin = await AdminRepository.findActiveByClientAndUsername(
      clientSlug,
      input.username
    );
    if (!admin) {
      const master = await AdminRepository.getActiveMaster();
      if (master?.username === input.username) {
        admin = master;
      }
    }

    const passwordMatches = await PasswordHasher.verify(
      input.password,
      admin?.passwordHash ?? null
    );
    if (!admin || !passwordMatches) {
      return fail(
        AdminErrors.InvalidCredentials,
        `login failed for username=${input.username} clientSlug=${clientSlug} (${
          admin ? "password mismatch" : "no matching admin"
        })`
      );
    }

    if (
      admin.clientId !== null &&
      !(await AdminRepository.isClientActive(admin.clientId))
    ) {
      return fail(
        AdminErrors.ClientInactive,
        `client ${admin.clientId} inactive (admin ${admin.id})`
      );
    }

    const token = await AdminToken.issue(admin.id, admin.clientId);
    return ok({ token, admin: AdminService.toProfile(admin) });
  }

  static async getProfile(auth: {
    adminId: number;
    clientId: string | null;
  }): Promise<Result<AdminProfile>> {
    const admin = await AdminRepository.findActiveById(auth.adminId);
    if (!admin || admin.clientId !== auth.clientId) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${auth.adminId} (clientId=${auth.clientId ?? "null"}) not found at getProfile`
      );
    }
    return ok(AdminService.toProfile(admin));
  }

  static async updateProfile(
    auth: { adminId: number; clientId: string | null },
    input: UpdateAdminInput
  ): Promise<Result<AdminProfile>> {
    const current = await AdminRepository.findActiveById(auth.adminId);
    if (!current || current.clientId !== auth.clientId) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${auth.adminId} (clientId=${auth.clientId ?? "null"}) not found at updateProfile read`
      );
    }

    const nextUsername = input.username ?? current.username;

    if (input.newPassword !== undefined) {
      const currentMatches = await PasswordHasher.verify(
        input.currentPassword ?? "",
        current.passwordHash
      );
      if (!currentMatches) {
        return fail(
          AdminErrors.InvalidCurrentPassword,
          `invalid currentPassword for admin ${auth.adminId} (clientId=${auth.clientId ?? "null"})`
        );
      }

      if (input.newPassword.toLowerCase() === nextUsername.toLowerCase()) {
        return fail(
          AdminErrors.PasswordSameAsUsername,
          `newPassword matches username for admin ${auth.adminId}`
        );
      }
    }

    if (
      input.username !== undefined &&
      input.username !== current.username &&
      current.clientId !== null
    ) {
      const existing = await AdminRepository.findActiveByClientAndUsername(
        current.clientId,
        input.username
      );
      if (existing) {
        return fail(
          AdminErrors.UsernameTaken,
          `username "${input.username}" already taken in client "${current.clientId}"`
        );
      }
    }

    const patch: Partial<
      Pick<AdminRow, "username" | "language" | "passwordHash">
    > = {};
    if (input.username !== undefined && input.username !== current.username) {
      patch.username = input.username;
    }
    if (input.language !== undefined && input.language !== current.language) {
      patch.language = input.language;
    }
    if (input.newPassword !== undefined) {
      patch.passwordHash = await PasswordHasher.hash(input.newPassword);
    }

    if (Object.keys(patch).length === 0) {
      return ok(AdminService.toProfile(current));
    }

    const updated = await AdminRepository.updateActiveById(current.id, patch);
    if (!updated) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${auth.adminId} (clientId=${auth.clientId ?? "null"}) vanished between read and update in updateProfile`
      );
    }
    return ok(AdminService.toProfile(updated));
  }

  private static toProfile(row: AdminRow): AdminProfile {
    return {
      id: row.id,
      username: row.username,
      language: row.language,
    };
  }
}
