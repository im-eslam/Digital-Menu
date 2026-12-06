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

export type AdminRow = typeof adminUsers.$inferSelect;

class AdminRepository {
  static async isClientActive(clientId: string): Promise<boolean> {
    const [row] = await db
      .select({ isActive: clients.isActive })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);

    return row?.isActive ?? false;
  }

  static async getActiveById(id: number): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(and(eq(adminUsers.id, id), isNull(adminUsers.deletedAt)))
      .limit(1);

    return row ?? null;
  }

  static async getActiveByClientIdAndUsername(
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

  static async updateById(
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

type TokenOutcome =
  | {
      readonly ok: true;
      readonly adminId: number;
      readonly clientId: string | null;
    }
  | {
      readonly ok: false;
      readonly reason: "missing_token" | "expired" | "invalid";
      readonly cause?: unknown;
    };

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
  ): Promise<TokenOutcome> {
    const token = AdminToken.extractBearerToken(authorizationHeader);
    if (!token) {
      return {
        ok: false,
        reason: "missing_token",
        cause: "missing or malformed bearer token",
      };
    }

    let rawPayload: unknown;
    try {
      rawPayload = await verify(token, env.jwtSecret, "HS256");
    } catch (err) {
      return {
        ok: false,
        reason: err instanceof JwtTokenExpired ? "expired" : "invalid",
        cause: err,
      };
    }

    const parsed = AdminToken.tokenPayloadSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return { ok: false, reason: "invalid", cause: parsed.error };
    }

    if (
      parsed.data.clientId !== null &&
      parsed.data.clientId !== requestedClientId
    ) {
      return {
        ok: false,
        reason: "invalid",
        cause: `scope mismatch: token clientId=${parsed.data.clientId} requested=${requestedClientId}`,
      };
    }

    return {
      ok: true,
      adminId: parsed.data.adminId,
      clientId: parsed.data.clientId,
    };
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
    clientId: string
  ): Promise<Result<AdminRow>> {
    const token = await AdminToken.authenticate(authorizationHeader, clientId);
    if (!token.ok) {
      return fail(
        token.reason === "expired"
          ? AdminErrors.TokenExpired
          : AdminErrors.Unauthorized,
        token.cause
      );
    }

    const admin = await AdminRepository.getActiveById(token.adminId);
    if (!admin || admin.clientId !== token.clientId) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${token.adminId} (clientId=${token.clientId ?? "null"}) not found or deleted`
      );
    }

    if (!AdminService.isMaster(admin)) {
      const clientCheck = await AdminService.verifyClient(admin.clientId!);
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
    let admin = await AdminRepository.getActiveByClientIdAndUsername(
      clientId,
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
        `login failed for username=${input.username} clientId=${clientId} (${
          admin ? "password mismatch" : "no matching admin"
        })`
      );
    }

    if (!AdminService.isMaster(admin)) {
      const clientCheck = await AdminService.verifyClient(admin.clientId!);
      if (!clientCheck.isSuccess) {
        return clientCheck;
      }
    }

    const token = await AdminToken.issue(admin.id, admin.clientId);
    return ok({ token, admin: AdminService.toProfile(admin) });
  }

  static async getProfile(adminId: number): Promise<Result<AdminProfile>> {
    const admin = await AdminRepository.getActiveById(adminId);
    if (!admin) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${adminId} not found or deleted at getProfile`
      );
    }
    return ok(AdminService.toProfile(admin));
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
      return ok(AdminService.toProfile(current));
    }

    if (passwordChanged) {
      const currentPasswordMatches = await PasswordHasher.verify(
        input.currentPassword ?? "",
        current.passwordHash
      );
      if (!currentPasswordMatches) {
        return fail(
          AdminErrors.InvalidCurrentPassword,
          `invalid currentPassword for admin ${current.id} (clientId=${current.clientId ?? "null"})`
        );
      }

      const nextUsername = input.username ?? current.username;
      if (input.newPassword!.toLowerCase() === nextUsername.toLowerCase()) {
        return fail(
          AdminErrors.PasswordSameAsUsername,
          `newPassword matches username for admin ${current.id}`
        );
      }
    }

    if (usernameChanged && !AdminService.isMaster(current)) {
      const existing = await AdminRepository.getActiveByClientIdAndUsername(
        current.clientId!,
        input.username!
      );
      if (existing) {
        return fail(
          AdminErrors.UsernameTaken,
          `username "${input.username}" already taken in client "${current.clientId}"`
        );
      }
    }

    const updated = await AdminRepository.updateById(current.id, {
      username: usernameChanged ? input.username : undefined,
      language: languageChanged ? input.language : undefined,
      passwordHash: passwordChanged
        ? await PasswordHasher.hash(input.newPassword!)
        : undefined,
    });
    if (!updated) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${current.id} (clientId=${current.clientId ?? "null"}) vanished before update`
      );
    }

    return ok(AdminService.toProfile(updated));
  }

  private static async verifyClient(clientId: string): Promise<Result<void>> {
    if (!(await AdminRepository.isClientActive(clientId))) {
      return fail(AdminErrors.ClientInactive, `client ${clientId} inactive`);
    }
    return ok();
  }

  private static isMaster(admin: AdminRow): boolean {
    return admin.clientId === null;
  }

  private static toProfile(row: AdminRow): AdminProfile {
    return {
      id: row.id,
      username: row.username,
      language: row.language,
    };
  }
}
