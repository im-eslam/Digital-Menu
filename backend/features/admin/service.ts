import {
  randomBytes,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { sign, verify } from "hono/jwt";
import { z } from "zod";
import { fail, ok, type Result } from "../../common/results.ts";
import { db } from "../../data/db.ts";
import { adminUsers, CLIENT_LIMITS, clients } from "../../data/schema.ts";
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
      .where(eq(clients.slug, slug))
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

  static async findActiveByUsername(
    clientSlug: string,
    username: string
  ): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(
        and(
          or(
            eq(adminUsers.clientSlug, clientSlug),
            isNull(adminUsers.clientSlug)
          ),
          eq(adminUsers.username, username),
          isNull(adminUsers.deletedAt)
        )
      )
      .orderBy(sql`${adminUsers.clientSlug} NULLS FIRST`)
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

class PasswordHasher {
  private static readonly params = { N: 16384, r: 8, p: 1 } as const;
  private static readonly saltBytes = 16;
  private static readonly keyBytes = 64;
  private static readonly dummyHash = [
    "scrypt",
    PasswordHasher.params.N,
    PasswordHasher.params.r,
    PasswordHasher.params.p,
    "0".repeat(PasswordHasher.saltBytes * 2),
    "0".repeat(PasswordHasher.keyBytes * 2),
  ].join("$");

  static async hash(password: string): Promise<string> {
    const salt = randomBytes(PasswordHasher.saltBytes).toString("hex");
    const key = await PasswordHasher.deriveKey(
      password,
      salt,
      PasswordHasher.params
    );
    const { N, r, p } = PasswordHasher.params;
    return ["scrypt", N, r, p, salt, key.toString("hex")].join("$");
  }

  static async verify(
    password: string,
    stored: string | null
  ): Promise<boolean> {
    const parsed = PasswordHasher.parse(stored ?? PasswordHasher.dummyHash);
    const actual = await PasswordHasher.deriveKey(
      password,
      parsed.salt,
      parsed.options
    );
    return stored !== null && timingSafeEqual(actual, parsed.key);
  }

  private static parse(stored: string) {
    const parts = stored.split("$");
    if (parts.length !== 6) {
      throw new Error("Malformed password hash");
    }
    const [algorithm, rawN, rawR, rawP, salt, keyHex] = parts;
    const N = Number(rawN);
    const r = Number(rawR);
    const p = Number(rawP);
    const key = Buffer.from(keyHex, "hex");

    if (
      algorithm !== "scrypt" ||
      !salt ||
      !Number.isInteger(N) ||
      !Number.isInteger(r) ||
      !Number.isInteger(p) ||
      key.length !== PasswordHasher.keyBytes
    ) {
      throw new Error("Malformed password hash");
    }
    return { salt, key, options: { N, r, p } satisfies ScryptOptions };
  }

  private static deriveKey(
    password: string,
    salt: string,
    options: ScryptOptions
  ): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      scrypt(password, salt, PasswordHasher.keyBytes, options, (error, key) =>
        error ? reject(error) : resolve(key)
      );
    });
  }
}

class AdminTokenService {
  private static readonly payloadSchema = z.object({
    adminId: z.number().int().min(1),
    clientSlug: z.string().max(CLIENT_LIMITS.slug.max).nullable(),
    isMaster: z.boolean(),
    exp: z.number(),
  });

  static async authenticate(
    authorizationHeader: string | undefined,
    clientSlug: string
  ): Promise<{ adminId: number; isMaster: boolean } | null> {
    const token = AdminTokenService.extractBearerToken(authorizationHeader);
    if (!token) return null;

    let rawPayload: unknown;
    try {
      rawPayload = await verify(token, env.jwtSecret, "HS256");
    } catch {
      return null;
    }

    const parsed = AdminTokenService.payloadSchema.safeParse(rawPayload);
    if (!parsed.success) return null;

    const { adminId, isMaster, clientSlug: tokenClientSlug } = parsed.data;
    if (isMaster ? tokenClientSlug !== null : tokenClientSlug !== clientSlug) {
      return null;
    }

    return { adminId, isMaster };
  }

  static issue(clientSlug: string | null, adminId: number): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const TOKEN_TTL_SECONDS = 2 * 60 * 60;
    return sign(
      {
        adminId,
        clientSlug,
        isMaster: clientSlug === null,
        iat: now,
        exp: now + TOKEN_TTL_SECONDS,
      },
      env.jwtSecret,
      "HS256"
    );
  }

  private static extractBearerToken(
    authorizationHeader: string | undefined
  ): string | null {
    if (!authorizationHeader) return null;
    const parts = authorizationHeader.trim().split(/\s+/);
    if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer") {
      return null;
    }
    return parts[1] || null;
  }
}

export class AdminService {
  static async authenticate(
    authorizationHeader: string | undefined,
    clientSlug: string
  ): Promise<Result<{ adminId: number; isMaster: boolean }>> {
    const payload = await AdminTokenService.authenticate(
      authorizationHeader,
      clientSlug
    );
    if (!payload) {
      return fail(AdminErrors.Unauthorized);
    }

    const { adminId, isMaster } = payload;
    const scope = isMaster ? null : clientSlug;
    const admin = await AdminRepository.findActiveById(scope, adminId);
    if (!admin) {
      return fail(AdminErrors.Unauthorized);
    }

    if (!isMaster && !(await AdminRepository.isClientActive(clientSlug))) {
      return fail(AdminErrors.ClientInactive);
    }

    return ok({ adminId: admin.id, isMaster });
  }

  static async login(
    clientSlug: string,
    input: LoginInput
  ): Promise<Result<AdminLoginResponse>> {
    const admin = await AdminRepository.findActiveByUsername(
      clientSlug,
      input.username
    );
    const matches = await PasswordHasher.verify(
      input.password,
      admin?.passwordHash ?? null
    );
    if (!admin || !matches) {
      return fail(AdminErrors.InvalidCredentials);
    }

    if (
      admin.clientSlug !== null &&
      !(await AdminRepository.isClientActive(clientSlug))
    ) {
      return fail(AdminErrors.ClientInactive);
    }

    const token = await AdminTokenService.issue(admin.clientSlug, admin.id);
    return ok({ token, admin: AdminService.toProfile(admin) });
  }

  static async getProfile(
    clientSlug: string | null,
    adminId: number
  ): Promise<Result<AdminProfile>> {
    const admin = await AdminRepository.findActiveById(clientSlug, adminId);
    if (!admin) {
      return fail(AdminErrors.Unauthorized);
    }
    return ok(AdminService.toProfile(admin));
  }

  static async updateProfile(
    clientSlug: string | null,
    adminId: number,
    input: UpdateAdminInput
  ): Promise<Result<AdminProfile>> {
    const current = await AdminRepository.findActiveById(clientSlug, adminId);
    if (!current) {
      return fail(AdminErrors.Unauthorized);
    }

    const languageChanged =
      input.language !== undefined && input.language !== current.language;
    const passwordChanged = input.newPassword !== undefined;

    if (!languageChanged && !passwordChanged) {
      return ok(AdminService.toProfile(current));
    }

    if (
      input.newPassword !== undefined &&
      input.newPassword.toLowerCase() === current.username.toLowerCase()
    ) {
      return fail(AdminErrors.PasswordSameAsUsername);
    }

    const patch: Partial<Pick<AdminRow, "language" | "passwordHash">> = {};
    if (languageChanged && input.language) patch.language = input.language;
    if (input.newPassword !== undefined) {
      patch.passwordHash = await PasswordHasher.hash(input.newPassword);
    }

    const updated = await AdminRepository.updateActive(
      clientSlug,
      adminId,
      patch
    );
    if (!updated) {
      return fail(AdminErrors.Unauthorized);
    }
    return ok(AdminService.toProfile(updated));
  }

  private static toProfile(row: AdminRow): AdminProfile {
    return { id: row.id, username: row.username, language: row.language };
  }
}
