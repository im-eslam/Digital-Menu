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
  static async findClientById(
    clientId: string
  ): Promise<{ isActive: boolean } | null> {
    const [row] = await db
      .select({ isActive: clients.isActive })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);

    return row ?? null;
  }

  static async findActiveById(id: number): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(and(eq(adminUsers.id, id), isNull(adminUsers.deletedAt)))
      .limit(1);

    return row ?? null;
  }

  static async findActiveByClientIdAndUsername(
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
    clientId: string
  ): Promise<Result<AdminRow>> {
    const claims = await AdminToken.authenticate(authorizationHeader, clientId);
    if (!claims.isSuccess) {
      return claims;
    }

    const admin = await AdminRepository.findActiveById(claims.value.adminId);
    if (!admin || admin.clientId !== claims.value.clientId) {
      return fail(
        AdminErrors.Unauthorized,
        `admin ${claims.value.adminId} (clientId=${claims.value.clientId ?? "null"}) not found or deleted`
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
    const admin = await AdminService.findForLogin(clientId, input.username);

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

  static getProfile(admin: AdminRow): Result<AdminProfile> {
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
      const nextUsername = input.username ?? current.username;
      const passwordCheck = await AdminService.checkPasswordChange(
        current,
        input.currentPassword ?? "",
        input.newPassword!,
        nextUsername
      );
      if (!passwordCheck.isSuccess) {
        return passwordCheck;
      }
    }

    if (usernameChanged && !AdminService.isMaster(current)) {
      const usernameCheck = await AdminService.checkUsernameAvailable(
        current.clientId!,
        input.username!
      );
      if (!usernameCheck.isSuccess) {
        return usernameCheck;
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
    const client = await AdminRepository.findClientById(clientId);
    if (!client) {
      return fail(AdminErrors.ClientNotFound, `client ${clientId} not found`);
    }
    if (!client.isActive) {
      return fail(AdminErrors.ClientInactive, `client ${clientId} inactive`);
    }
    return ok();
  }

  private static async findForLogin(
    clientId: string,
    username: string
  ): Promise<AdminRow | null> {
    const tenant = await AdminRepository.findActiveByClientIdAndUsername(
      clientId,
      username
    );
    if (tenant) {
      return tenant;
    }

    const master = await AdminRepository.getActiveMaster();
    return master?.username === username ? master : null;
  }

  private static async checkPasswordChange(
    current: AdminRow,
    currentPassword: string,
    newPassword: string,
    nextUsername: string
  ): Promise<Result> {
    const currentMatches = await PasswordHasher.verify(
      currentPassword,
      current.passwordHash
    );
    if (!currentMatches) {
      return fail(
        AdminErrors.InvalidCurrentPassword,
        `invalid currentPassword for admin ${current.id} (clientId=${current.clientId ?? "null"})`
      );
    }

    if (newPassword.toLowerCase() === nextUsername.toLowerCase()) {
      return fail(
        AdminErrors.PasswordSameAsUsername,
        `newPassword matches username for admin ${current.id}`
      );
    }

    return ok();
  }

  private static async checkUsernameAvailable(
    clientId: string,
    username: string
  ): Promise<Result> {
    const existing = await AdminRepository.findActiveByClientIdAndUsername(
      clientId,
      username
    );
    if (existing) {
      return fail(
        AdminErrors.UsernameTaken,
        `username "${username}" already taken in client "${clientId}"`
      );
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
