// import { createError } from "../../common/results.ts";

// export const AdminErrors = {
//   InvalidCredentials: createError(
//     "AUTH_INVALID_CREDENTIALS",
//     "Invalid admin credentials."
//   ),
//   Unauthorized: createError("AUTH_UNAUTHORIZED", "Admin session required."),
//   NotFound: createError("ADMIN_NOT_FOUND", "Admin account not found."),
//   CurrentPasswordRequired: createError(
//     "ADMIN_CURRENT_PASSWORD_REQUIRED",
//     "Current password is required to change username or password."
//   ),
//   WrongCurrentPassword: createError(
//     "ADMIN_WRONG_CURRENT_PASSWORD",
//     "Current password did not match."
//   ),
//   UsernameInvalid: createError(
//     "ADMIN_USERNAME_INVALID",
//     "Username failed format validation."
//   ),
//   UsernameTaken: createError(
//     "ADMIN_USERNAME_TAKEN",
//     "Username already taken for this client."
//   ),
//   PasswordTooShort: createError(
//     "ADMIN_PASSWORD_TOO_SHORT",
//     "Password shorter than minimum length."
//   ),
//   PasswordTooLong: createError(
//     "ADMIN_PASSWORD_TOO_LONG",
//     "Password exceeds maximum byte length."
//   ),
//   PasswordSameAsUsername: createError(
//     "ADMIN_PASSWORD_SAME_AS_USERNAME",
//     "Password must differ from username."
//   ),
//   LanguageInvalid: createError(
//     "ADMIN_LANGUAGE_INVALID",
//     "Language must be en or ar."
//   ),
//   NothingToUpdate: createError(
//     "ADMIN_NOTHING_TO_UPDATE",
//     "No updatable fields provided."
//   ),
// } as const;
