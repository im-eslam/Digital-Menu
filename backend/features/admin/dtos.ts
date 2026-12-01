// import { Result } from "../../common/results.ts";
// import { ADMIN_LIMITS } from "../../data/schema.ts";
// import { AdminErrors } from "./errors.ts";

// export type AdminLanguage = "en" | "ar";

// export interface AdminReadDto {
//   readonly id: number;
//   readonly clientId: string;
//   readonly username: string;
//   readonly language: AdminLanguage;
// }

// export interface LoginWriteDto {
//   readonly username: string;
//   readonly password: string;
// }

// export interface UpdateAdminWriteDto {
//   readonly currentPassword?: string;
//   readonly username?: string;
//   readonly newPassword?: string;
//   readonly language?: AdminLanguage;
// }

// export function toAdminReadDto(row: {
//   id: number;
//   clientId: string;
//   username: string;
//   language: string;
// }): AdminReadDto {
//   return {
//     id: row.id,
//     clientId: row.clientId,
//     username: row.username,
//     language: row.language === "ar" ? "ar" : "en",
//   };
// }

// export function parseLoginDto(
//   raw: Record<string, unknown>
// ): Result<LoginWriteDto> {
//   const username =
//     typeof raw.username === "string" ? raw.username.trim().toLowerCase() : "";
//   const password = typeof raw.password === "string" ? raw.password : "";

//   if (
//     !username ||
//     username.length > ADMIN_LIMITS.username.max ||
//     !password ||
//     password.length > ADMIN_LIMITS.password.max
//   ) {
//     return Result.fail("Unauthorized", AdminErrors.InvalidCredentials);
//   }

//   return Result.ok({ username, password });
// }

// export function parseUpdateAdminDto(
//   raw: Record<string, unknown>
// ): Result<UpdateAdminWriteDto> {
//   let username: string | undefined;
//   if (raw.username !== undefined) {
//     if (typeof raw.username !== "string") {
//       return Result.fail("Validation", AdminErrors.UsernameInvalid);
//     }
//     username = raw.username.trim().toLowerCase();
//     if (!ADMIN_LIMITS.username.pattern.test(username)) {
//       return Result.fail("Validation", AdminErrors.UsernameInvalid);
//     }
//   }

//   let newPassword: string | undefined;
//   if (raw.newPassword !== undefined) {
//     if (typeof raw.newPassword !== "string") {
//       return Result.fail("Validation", AdminErrors.PasswordTooShort);
//     }
//     newPassword = raw.newPassword;
//     if (newPassword.length < ADMIN_LIMITS.password.min) {
//       return Result.fail("Validation", AdminErrors.PasswordTooShort);
//     }
//     if (
//       new TextEncoder().encode(newPassword).length > ADMIN_LIMITS.password.max
//     ) {
//       return Result.fail("Validation", AdminErrors.PasswordTooLong);
//     }
//   }

//   let currentPassword: string | undefined;
//   if (raw.currentPassword !== undefined) {
//     if (typeof raw.currentPassword !== "string" || !raw.currentPassword) {
//       return Result.fail("Validation", AdminErrors.CurrentPasswordRequired);
//     }
//     currentPassword = raw.currentPassword;
//   }

//   let language: AdminLanguage | undefined;
//   if (raw.language !== undefined) {
//     if (raw.language !== "en" && raw.language !== "ar") {
//       return Result.fail("Validation", AdminErrors.LanguageInvalid);
//     }
//     language = raw.language;
//   }

//   if (
//     username === undefined &&
//     newPassword === undefined &&
//     language === undefined
//   ) {
//     return Result.fail("Validation", AdminErrors.NothingToUpdate);
//   }

//   return Result.ok({ currentPassword, username, newPassword, language });
// }
