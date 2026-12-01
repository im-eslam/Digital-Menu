// import {
//   createHash,
//   randomBytes,
//   scrypt as scryptCallback,
//   timingSafeEqual,
// } from "node:crypto";
// import { promisify } from "node:util";
// import { and, eq, gt, isNull, lt, ne } from "drizzle-orm";
// import { Result } from "../../common/results.ts";
// import { db } from "../../data/db.ts";
// import { ADMIN_LIMITS, adminSessions, adminUsers } from "../../data/schema.ts";
// import {
//   toAdminReadDto,
//   type AdminReadDto,
//   type LoginWriteDto,
//   type UpdateAdminWriteDto,
// } from "./dtos.ts";
// import { AdminErrors } from "./errors.ts";

// const scrypt = promisify(scryptCallback);
// const KEY_LEN = 64;
// export const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

// const DUMMY_HASH = await hashPassword("dummy-constant-time-password");

// export interface LoginSessionResult {
//   readonly admin: AdminReadDto;
//   readonly token: string;
// }

// export const adminService = {
//   async login(
//     clientId: string,
//     dto: LoginWriteDto
//   ): Promise<Result<LoginSessionResult>> {
//     const admin = await findActiveByUsername(clientId, dto.username);
//     const valid = await verifyPassword(
//       dto.password,
//       admin?.passwordHash ?? DUMMY_HASH
//     );

//     if (!admin || !valid) {
//       return Result.fail("Unauthorized", AdminErrors.InvalidCredentials);
//     }

//     const token = await createSession(admin.id);
//     return Result.ok({ admin: toAdminReadDto(admin), token });
//   },

//   async logout(token: string): Promise<Result> {
//     await db
//       .delete(adminSessions)
//       .where(eq(adminSessions.tokenHash, hashToken(token)));
//     return Result.ok();
//   },

//   async getSessionAdmin(
//     clientId: string,
//     token: string
//   ): Promise<Result<AdminReadDto>> {
//     const [row] = await db
//       .select({
//         id: adminUsers.id,
//         clientId: adminUsers.clientId,
//         username: adminUsers.username,
//         language: adminUsers.language,
//       })
//       .from(adminSessions)
//       .innerJoin(adminUsers, eq(adminUsers.id, adminSessions.userId))
//       .where(
//         and(
//           eq(adminSessions.tokenHash, hashToken(token)),
//           gt(adminSessions.expiresAt, new Date()),
//           isNull(adminUsers.deletedAt),
//           eq(adminUsers.clientId, clientId)
//         )
//       )
//       .limit(1);

//     if (!row) {
//       return Result.fail("Unauthorized", AdminErrors.Unauthorized);
//     }

//     return Result.ok(toAdminReadDto(row));
//   },

//   async updateAccount(
//     clientId: string,
//     adminId: number,
//     currentToken: string,
//     dto: UpdateAdminWriteDto
//   ): Promise<Result<AdminReadDto>> {
//     const existing = await findActiveById(clientId, adminId);
//     if (!existing) {
//       return Result.fail("NotFound", AdminErrors.NotFound);
//     }

//     const nextUsername = dto.username ?? existing.username;
//     const usernameChanged = nextUsername !== existing.username;
//     const passwordChanged = dto.newPassword !== undefined;
//     const languageChanged =
//       dto.language !== undefined && dto.language !== existing.language;

//     if (!usernameChanged && !passwordChanged && !languageChanged) {
//       return Result.ok(toAdminReadDto(existing));
//     }

//     if (usernameChanged || passwordChanged) {
//       if (!dto.currentPassword) {
//         return Result.fail("Validation", AdminErrors.CurrentPasswordRequired);
//       }
//       const verified = await verifyPassword(
//         dto.currentPassword,
//         existing.passwordHash
//       );
//       if (!verified) {
//         return Result.fail("Forbidden", AdminErrors.WrongCurrentPassword);
//       }
//     }

//     if (dto.newPassword !== undefined) {
//       const passwordCheck = checkPasswordRules(dto.newPassword, nextUsername);
//       if (passwordCheck.isFailure) {
//         return Result.fail(passwordCheck.errorType, passwordCheck.error);
//       }
//     }

//     if (usernameChanged) {
//       const conflict = await checkUsernameConflict(
//         clientId,
//         nextUsername,
//         adminId
//       );
//       if (conflict.isFailure) {
//         return Result.fail(conflict.errorType, conflict.error);
//       }
//     }

//     const updates: Partial<typeof adminUsers.$inferInsert> = {
//       updatedAt: new Date(),
//     };
//     if (usernameChanged) updates.username = nextUsername;
//     if (languageChanged && dto.language) updates.language = dto.language;
//     if (dto.newPassword !== undefined) {
//       updates.passwordHash = await hashPassword(dto.newPassword);
//     }

//     const [updated] = await db
//       .update(adminUsers)
//       .set(updates)
//       .where(
//         and(
//           eq(adminUsers.id, adminId),
//           eq(adminUsers.clientId, clientId),
//           isNull(adminUsers.deletedAt)
//         )
//       )
//       .returning();

//     if (!updated) {
//       return Result.fail("NotFound", AdminErrors.NotFound);
//     }

//     if (passwordChanged) {
//       await revokeOtherSessions(adminId, currentToken);
//     }

//     return Result.ok(toAdminReadDto(updated));
//   },

//   async upsertAdmin(
//     clientId: string,
//     rawUsername: string,
//     password: string
//   ): Promise<Result<{ admin: AdminReadDto; created: boolean }>> {
//     const username = rawUsername.trim().toLowerCase();
//     if (!ADMIN_LIMITS.username.pattern.test(username)) {
//       return Result.fail("Validation", AdminErrors.UsernameInvalid);
//     }

//     const passwordCheck = checkPasswordRules(password, username);
//     if (passwordCheck.isFailure) {
//       return Result.fail(passwordCheck.errorType, passwordCheck.error);
//     }

//     const passwordHash = await hashPassword(password);
//     const existing = await findActiveByUsername(clientId, username);

//     if (existing) {
//       const [updated] = await db
//         .update(adminUsers)
//         .set({ passwordHash, updatedAt: new Date() })
//         .where(eq(adminUsers.id, existing.id))
//         .returning();
//       await revokeOtherSessions(existing.id);
//       return Result.ok({ admin: toAdminReadDto(updated), created: false });
//     }

//     const [created] = await db
//       .insert(adminUsers)
//       .values({ clientId, username, passwordHash })
//       .returning();

//     return Result.ok({ admin: toAdminReadDto(created), created: true });
//   },
// } as const;

// // ==== Helper Functions ====

// function hashToken(token: string): string {
//   return createHash("sha256").update(token).digest("hex");
// }

// async function hashPassword(password: string): Promise<string> {
//   const salt = randomBytes(16).toString("hex");
//   const derived = (await scrypt(password, salt, KEY_LEN)) as Buffer;
//   return `${salt}:${derived.toString("hex")}`;
// }

// async function verifyPassword(
//   password: string,
//   storedHash: string
// ): Promise<boolean> {
//   const [salt, keyHex] = storedHash.split(":");
//   if (!salt || !keyHex) return false;
//   const expected = Buffer.from(keyHex, "hex");
//   const actual = (await scrypt(password, salt, expected.length)) as Buffer;
//   return actual.length === expected.length && timingSafeEqual(actual, expected);
// }

// function checkPasswordRules(password: string, username: string): Result {
//   if (password.length < ADMIN_LIMITS.password.min) {
//     return Result.fail("Validation", AdminErrors.PasswordTooShort);
//   }
//   if (new TextEncoder().encode(password).length > ADMIN_LIMITS.password.max) {
//     return Result.fail("Validation", AdminErrors.PasswordTooLong);
//   }
//   if (password.toLowerCase() === username.toLowerCase()) {
//     return Result.fail("Validation", AdminErrors.PasswordSameAsUsername);
//   }
//   return Result.ok();
// }

// async function findActiveByUsername(clientId: string, username: string) {
//   const [row] = await db
//     .select()
//     .from(adminUsers)
//     .where(
//       and(
//         eq(adminUsers.clientId, clientId),
//         eq(adminUsers.username, username),
//         isNull(adminUsers.deletedAt)
//       )
//     )
//     .limit(1);
//   return row ?? null;
// }

// async function findActiveById(clientId: string, id: number) {
//   const [row] = await db
//     .select()
//     .from(adminUsers)
//     .where(
//       and(
//         eq(adminUsers.id, id),
//         eq(adminUsers.clientId, clientId),
//         isNull(adminUsers.deletedAt)
//       )
//     )
//     .limit(1);
//   return row ?? null;
// }

// async function checkUsernameConflict(
//   clientId: string,
//   username: string,
//   excludeId: number
// ): Promise<Result> {
//   const [taken] = await db
//     .select({ id: adminUsers.id })
//     .from(adminUsers)
//     .where(
//       and(
//         eq(adminUsers.clientId, clientId),
//         eq(adminUsers.username, username),
//         ne(adminUsers.id, excludeId),
//         isNull(adminUsers.deletedAt)
//       )
//     )
//     .limit(1);

//   return taken
//     ? Result.fail("Conflict", AdminErrors.UsernameTaken)
//     : Result.ok();
// }

// async function createSession(adminId: number): Promise<string> {
//   const token = randomBytes(32).toString("base64url");
//   const now = new Date();

//   await db.delete(adminSessions).where(lt(adminSessions.expiresAt, now));
//   await db.insert(adminSessions).values({
//     tokenHash: hashToken(token),
//     userId: adminId,
//     expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
//   });

//   return token;
// }

// async function revokeOtherSessions(
//   adminId: number,
//   keepToken?: string
// ): Promise<void> {
//   const ownerFilter = eq(adminSessions.userId, adminId);
//   await db
//     .delete(adminSessions)
//     .where(
//       keepToken
//         ? and(ownerFilter, ne(adminSessions.tokenHash, hashToken(keepToken)))
//         : ownerFilter
//     );
// }
