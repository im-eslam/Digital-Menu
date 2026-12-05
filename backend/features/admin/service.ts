import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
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
  static async isClientActive(slug: string): Promise<boolean> {
    const [row] = await db
      .select({ isActive: clients.isActive })
      .from(clients)
      .where(eq(clients.id, slug))
      .limit(1);

    return row?.isActive ?? false;
  }

  static async findActiveById(
    clientSlug: string | null,
    id: number
  ): Promise<AdminRow | null> {
    const isMasterAdmin = clientSlug === null;

    const [row] = await db
      .select()
      .from(adminUsers)
      .where(
        and(
          eq(adminUsers.id, id),
          isMasterAdmin
            ? isNull(adminUsers.clientSlug)
            : eq(adminUsers.clientSlug, clientSlug),
          isNull(adminUsers.deletedAt)
        )
      )
      .limit(1);

    return row ?? null;
  }

  static async findActiveMasterByUsername(
    username: string
  ): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(
        and(
          isNull(adminUsers.clientSlug),
          eq(adminUsers.username, username),
          isNull(adminUsers.deletedAt)
        )
      )
      .limit(1);

    return row ?? null;
  }

  static async findActiveTenantByUsername(
    clientSlug: string,
    username: string
  ): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(
        and(
          eq(adminUsers.clientSlug, clientSlug),
          eq(adminUsers.username, username),
          isNull(adminUsers.deletedAt)
        )
      )
      .limit(1);

    return row ?? null;
  }

  static async updateActive(
    clientSlug: string | null,
    id: number,
    patch: Partial<Pick<AdminRow, "language" | "passwordHash">>
  ): Promise<AdminRow | null> {
    const isMasterAdmin = clientSlug === null;

    const [row] = await db
      .update(adminUsers)
      .set({ ...patch, updatedAt: new Date() })
      .where(
        and(
          eq(adminUsers.id, id),
          isMasterAdmin
            ? isNull(adminUsers.clientSlug)
            : eq(adminUsers.clientSlug, clientSlug),
          isNull(adminUsers.deletedAt)
        )
      )
      .returning();

    return row ?? null;
  }
}

class AdminTokenService {
  private static readonly TOKEN_TTL_SECONDS = 2 * 60 * 60;
  private static readonly payloadSchema = z.object({
    adminId: z.number().int().min(1),
    clientSlug: z.string().max(CLIENT_LIMITS.id.max).nullable(),
    isMaster: z.boolean(),
  });

  static async issue(
    clientSlug: string | null,
    adminId: number
  ): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return sign(
      {
        adminId,
        clientSlug,
        isMaster: clientSlug === null,
        exp: now + AdminTokenService.TOKEN_TTL_SECONDS,
      },
      env.jwtSecret,
      "HS256"
    );
  }

  static async authenticate(
    authorizationHeader: string | undefined,
    clientSlug: string
  ): Promise<Result<{ adminId: number; isMaster: boolean }>> {
    const token = AdminTokenService.extractBearerToken(authorizationHeader);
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
      if (err instanceof JwtTokenExpired) {
        return fail(AdminErrors.TokenExpired, err);
      }
      return fail(AdminErrors.Unauthorized, err);
    }

    const parsed = AdminTokenService.payloadSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return fail(AdminErrors.Unauthorized, parsed.error);
    }

    const { adminId, isMaster, clientSlug: tokenSlug } = parsed.data;
    const scopeMatches = isMaster
      ? tokenSlug === null
      : tokenSlug === clientSlug;
    if (!scopeMatches) {
      return fail(
        AdminErrors.Unauthorized,
        `scope mismatch: token slug=${tokenSlug ?? "null"} requested=${clientSlug}`
      );
    }

    return ok({ adminId, isMaster });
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
  private static readonly KEY_LENGTH = 64;
  private static readonly SALT_BYTES = 16;
  private static readonly SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;
  private static readonly DUMMY_SALT = Buffer.alloc(PasswordHasher.SALT_BYTES);
  private static readonly HEX_PATTERN = /^[0-9a-f]+$/i;

  static async hash(password: string): Promise<string> {
    const salt = randomBytes(PasswordHasher.SALT_BYTES);
    const key = await PasswordHasher.deriveKey(password, salt);
    return `${salt.toString("hex")}:${key.toString("hex")}`;
  }

  static async verify(
    password: string,
    stored: string | null
  ): Promise<boolean> {
    if (!stored) {
      await PasswordHasher.deriveKey(password, PasswordHasher.DUMMY_SALT);
      return false;
    }

    const parts = stored.split(":");
    if (parts.length !== 2) {
      await PasswordHasher.deriveKey(password, PasswordHasher.DUMMY_SALT);
      return false;
    }

    const [saltHex, keyHex] = parts;
    if (
      saltHex.length !== PasswordHasher.SALT_BYTES * 2 ||
      keyHex.length !== PasswordHasher.KEY_LENGTH * 2 ||
      !PasswordHasher.HEX_PATTERN.test(saltHex) ||
      !PasswordHasher.HEX_PATTERN.test(keyHex)
    ) {
      await PasswordHasher.deriveKey(password, PasswordHasher.DUMMY_SALT);
      return false;
    }

    const expected = Buffer.from(keyHex, "hex");
    const actual = await PasswordHasher.deriveKey(
      password,
      Buffer.from(saltHex, "hex")
    );

    return (
      expected.length === actual.length && timingSafeEqual(actual, expected)
    );
  }

  private static deriveKey(password: string, salt: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      scrypt(
        password,
        salt,
        PasswordHasher.KEY_LENGTH,
        PasswordHasher.SCRYPT_OPTIONS,
        (error, key) => (error ? reject(error) : resolve(key))
      );
    });
  }
}

export class AdminService {
  static async authenticate(
    authorizationHeader: string | undefined,
    clientSlug: string
  ): Promise<Result<{ adminId: number; isMaster: boolean }>> {
    const claims = await AdminTokenService.authenticate(
      authorizationHeader,
      clientSlug
    );
    if (!claims.isSuccess) {
      return claims;
    }

    const { adminId, isMaster } = claims.value;
    const admin = await AdminRepository.findActiveById(
      isMaster ? null : clientSlug,
      adminId
    );
    if (!admin) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${adminId} (isMaster=${isMaster}) not found or deleted`
      );
    }

    if (!isMaster && !(await AdminRepository.isClientActive(clientSlug))) {
      return fail(AdminErrors.ClientInactive, `client ${clientSlug} inactive`);
    }

    return ok({ adminId, isMaster });
  }

  static async masterLogin(
    input: LoginInput
  ): Promise<Result<AdminLoginResponse>> {
    const admin = await AdminRepository.findActiveMasterByUsername(
      input.username
    );

    const passwordMatches = await PasswordHasher.verify(
      input.password,
      admin?.passwordHash ?? null
    );
    if (!admin || !passwordMatches) {
      return fail(
        AdminErrors.InvalidCredentials,
        `master login failed for username=${input.username} (${
          admin ? "password mismatch" : "no matching admin"
        })`
      );
    }

    const token = await AdminTokenService.issue(null, admin.id);
    return ok({ token, admin: AdminService.toProfile(admin) });
  }

  static async login(
    clientSlug: string,
    input: LoginInput
  ): Promise<Result<AdminLoginResponse>> {
    const admin = await AdminRepository.findActiveTenantByUsername(
      clientSlug,
      input.username
    );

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

    if (!(await AdminRepository.isClientActive(clientSlug))) {
      return fail(
        AdminErrors.ClientInactive,
        `client ${clientSlug} inactive (admin ${admin.id})`
      );
    }

    const token = await AdminTokenService.issue(clientSlug, admin.id);
    return ok({ token, admin: AdminService.toProfile(admin) });
  }

  static async getProfile(
    scope: string | null,
    adminId: number
  ): Promise<Result<AdminProfile>> {
    const admin = await AdminRepository.findActiveById(scope, adminId);
    if (!admin) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${adminId} (scope=${scope ?? "master"}) not found at getProfile`
      );
    }
    return ok(AdminService.toProfile(admin));
  }

  static async updateProfile(
    scope: string | null,
    adminId: number,
    input: UpdateAdminInput
  ): Promise<Result<AdminProfile>> {
    const current = await AdminRepository.findActiveById(scope, adminId);
    if (!current) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${adminId} (scope=${scope ?? "master"}) not found at updateProfile read`
      );
    }

    if (input.newPassword !== undefined) {
      const currentMatches = await PasswordHasher.verify(
        input.currentPassword ?? "",
        current.passwordHash
      );
      if (!currentMatches) {
        return fail(
          AdminErrors.InvalidCurrentPassword,
          `invalid currentPassword for admin ${adminId} (scope=${scope ?? "master"})`
        );
      }

      if (input.newPassword.toLowerCase() === current.username.toLowerCase()) {
        return fail(
          AdminErrors.PasswordSameAsUsername,
          `newPassword matches username for admin ${adminId}`
        );
      }
    }

    const patch: Partial<Pick<AdminRow, "language" | "passwordHash">> = {};
    if (input.language !== undefined && input.language !== current.language) {
      patch.language = input.language;
    }
    if (input.newPassword !== undefined) {
      patch.passwordHash = await PasswordHasher.hash(input.newPassword);
    }

    if (Object.keys(patch).length === 0) {
      return ok(AdminService.toProfile(current));
    }

    const updated = await AdminRepository.updateActive(scope, adminId, patch);
    if (!updated) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${adminId} (scope=${scope ?? "master"}) vanished between read and update in updateProfile`
      );
    }
    return ok(AdminService.toProfile(updated));
  }

  private static toProfile(row: AdminRow): AdminProfile {
    return { id: row.id, username: row.username, language: row.language };
  }
}
