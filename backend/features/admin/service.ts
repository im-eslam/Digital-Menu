import {
  randomBytes,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import { sign } from "hono/jwt";
import { fail, ok, type Result } from "../../common/results.ts";
import { db } from "../../data/db.ts";
import { adminUsers } from "../../data/schema.ts";
import { env } from "../../util/env.ts";
import type {
  AdminLoginResponse,
  AdminProfile,
} from "./dtos/admin-read-dto.ts";
import type { LoginInput, UpdateAdminInput } from "./dtos/admin-write-dto.ts";
import { AdminErrors } from "./errors.ts";

type AdminRow = typeof adminUsers.$inferSelect;

class AdminRepository {
  private static tenantFilter(clientSlug: string | null) {
    return clientSlug === null
      ? isNull(adminUsers.clientSlug)
      : eq(adminUsers.clientSlug, clientSlug);
  }

  static async findActiveById(
    clientSlug: string | null,
    id: number
  ): Promise<AdminRow | null> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(
        and(
          eq(adminUsers.id, id),
          AdminRepository.tenantFilter(clientSlug),
          isNull(adminUsers.deletedAt)
        )
      )
      .limit(1);
    return row ?? null;
  }

  /** Matches either a tenant admin for clientSlug or the master admin (client_slug IS NULL). */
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
      .orderBy(sql`${adminUsers.clientSlug} IS NOT NULL ASC`)
      .limit(1);
    return row ?? null;
  }

  static async isUsernameTaken(
    clientSlug: string | null,
    username: string,
    excludeId: number
  ): Promise<boolean> {
    const scopeFilter =
      clientSlug === null
        ? undefined
        : or(
            eq(adminUsers.clientSlug, clientSlug),
            isNull(adminUsers.clientSlug)
          );

    const [taken] = await db
      .select({ id: adminUsers.id })
      .from(adminUsers)
      .where(
        and(
          scopeFilter,
          eq(adminUsers.username, username),
          ne(adminUsers.id, excludeId),
          isNull(adminUsers.deletedAt)
        )
      )
      .limit(1);
    return taken !== undefined;
  }

  /** Returns null if no active admin matched. Rethrows everything else, including unique violations. */
  static async updateActive(
    clientSlug: string | null,
    id: number,
    patch: Partial<Pick<AdminRow, "username" | "language" | "passwordHash">>
  ): Promise<AdminRow | null> {
    const [row] = await db
      .update(adminUsers)
      .set({ ...patch, updatedAt: new Date() })
      .where(
        and(
          eq(adminUsers.id, id),
          AdminRepository.tenantFilter(clientSlug),
          isNull(adminUsers.deletedAt)
        )
      )
      .returning();
    return row ?? null;
  }

  /** Postgres 23505, wrapped or not. */
  static isUniqueViolation(error: unknown): boolean {
    if (typeof error !== "object" || error === null) return false;
    if ("code" in error && error.code === "23505") return true;
    return (
      "cause" in error &&
      typeof error.cause === "object" &&
      error.cause !== null &&
      "code" in error.cause &&
      error.cause.code === "23505"
    );
  }
}

/** scrypt hashing and timing defense. Changes when the algorithm or cost changes. */
export class PasswordHasher {
  private static readonly params = { N: 16384, r: 8, p: 1 } as const;
  private static readonly saltBytes = 16;
  private static readonly keyBytes = 64;

  /** Format: scrypt$N$r$p$saltHex$keyHex. Parameters travel with each hash. */
  static async hash(password: string): Promise<string> {
    const salt = randomBytes(PasswordHasher.saltBytes).toString("hex");
    const key = await PasswordHasher.deriveKey(
      password,
      salt,
      PasswordHasher.params
    );
    return PasswordHasher.format(salt, key.toString("hex"));
  }

  /**
   * Pass null when the account does not exist. scrypt runs either way,
   * so unknown usernames and wrong passwords take similar time.
   */
  static async verify(
    password: string,
    stored: string | null
  ): Promise<boolean> {
    const parsed = PasswordHasher.parse(stored ?? PasswordHasher.dummyHash());
    const actual = await PasswordHasher.deriveKey(
      password,
      parsed.salt,
      parsed.options
    );
    return stored !== null && timingSafeEqual(actual, parsed.key);
  }

  private static format(salt: string, keyHex: string): string {
    const { N, r, p } = PasswordHasher.params;
    return ["scrypt", N, r, p, salt, keyHex].join("$");
  }

  private static parse(stored: string) {
    const [algorithm, n, r, p, salt = "", keyHex = ""] = stored.split("$");
    const key = Buffer.from(keyHex, "hex");
    if (
      algorithm !== "scrypt" ||
      !salt ||
      key.length !== PasswordHasher.keyBytes
    ) {
      throw new Error("Malformed password hash");
    }
    return {
      salt,
      key,
      options: {
        N: Number(n),
        r: Number(r),
        p: Number(p),
      } satisfies ScryptOptions,
    };
  }

  private static dummyHash(): string {
    return PasswordHasher.format(
      "0".repeat(PasswordHasher.saltBytes * 2),
      "0".repeat(PasswordHasher.keyBytes * 2)
    );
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

/** Business flows. Changes when product rules change. */
export class AdminService {
  static async login(
    clientSlug: string,
    clientIsActive: boolean,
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

    if (!clientIsActive && admin.clientSlug !== null) {
      return fail(AdminErrors.ClientInactive);
    }

    const token = await AdminService.issueToken(admin.clientSlug, admin.id);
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

    const nextUsername = input.username ?? current.username;
    const usernameChanged = nextUsername !== current.username;
    const languageChanged =
      input.language !== undefined && input.language !== current.language;
    const passwordChanged = input.newPassword !== undefined;

    if (!usernameChanged && !languageChanged && !passwordChanged) {
      return ok(AdminService.toProfile(current));
    }

    if (
      input.newPassword !== undefined &&
      input.newPassword.toLowerCase() === nextUsername.toLowerCase()
    ) {
      return fail(AdminErrors.PasswordSameAsUsername);
    }

    if (
      usernameChanged &&
      (await AdminRepository.isUsernameTaken(clientSlug, nextUsername, adminId))
    ) {
      return fail(AdminErrors.UsernameTaken);
    }

    const patch: Partial<
      Pick<AdminRow, "username" | "language" | "passwordHash">
    > = {};
    if (usernameChanged) patch.username = nextUsername;
    if (languageChanged && input.language) patch.language = input.language;
    if (input.newPassword !== undefined) {
      patch.passwordHash = await PasswordHasher.hash(input.newPassword);
    }

    try {
      const updated = await AdminRepository.updateActive(
        clientSlug,
        adminId,
        patch
      );
      if (!updated) {
        return fail(AdminErrors.Unauthorized);
      }
      return ok(AdminService.toProfile(updated));
    } catch (error) {
      if (AdminRepository.isUniqueViolation(error)) {
        return fail(AdminErrors.UsernameTaken);
      }
      throw error;
    }
  }

  private static issueToken(
    clientSlug: string | null,
    adminId: number
  ): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return sign(
      {
        adminId,
        clientSlug,
        isMaster: clientSlug === null,
        iat: now,
        exp: now + 2 * 60 * 60,
      },
      env.jwtSecret,
      "HS256"
    );
  }

  private static toProfile(row: AdminRow): AdminProfile {
    return {
      id: row.id,
      username: row.username,
      language: row.language,
    };
  }
}
