import type { AppError } from "../../common/results.ts";
import type { FieldErrorMap } from "../../common/validation.ts";

export const AdminErrors = {
  UsernameRequired: { type: "Validation", code: "USERNAME_REQUIRED" },
  UsernameTooShort: { type: "Validation", code: "USERNAME_TOO_SHORT" },
  UsernameTooLong: { type: "Validation", code: "USERNAME_TOO_LONG" },
  UsernameInvalidFormat: {
    type: "Validation",
    code: "USERNAME_INVALID_FORMAT",
  },

  PasswordRequired: { type: "Validation", code: "PASSWORD_REQUIRED" },
  PasswordTooShort: { type: "Validation", code: "PASSWORD_TOO_SHORT" },
  PasswordTooLong: { type: "Validation", code: "PASSWORD_TOO_LONG" },
  CurrentPasswordRequired: {
    type: "Validation",
    code: "CURRENT_PASSWORD_REQUIRED",
  },

  LanguageInvalid: { type: "Validation", code: "LANGUAGE_INVALID" },

  PasswordSameAsUsername: {
    type: "Validation",
    code: "PASSWORD_SAME_AS_USERNAME",
  },
  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },

  InvalidCredentials: { type: "Unauthorized", code: "INVALID_CREDENTIALS" },
  InvalidCurrentPassword: {
    type: "Unauthorized",
    code: "INVALID_CURRENT_PASSWORD",
  },
  Unauthorized: { type: "Unauthorized", code: "UNAUTHORIZED" },
  TokenExpired: { type: "Unauthorized", code: "TOKEN_EXPIRED" },

  ClientInactive: { type: "Forbidden", code: "CLIENT_INACTIVE" },
} as const satisfies Record<string, AppError>;

export const ADMIN_FIELD_ERROR_MAP: FieldErrorMap = {
  username: {
    too_small: AdminErrors.UsernameTooShort,
    too_big: AdminErrors.UsernameTooLong,
    invalid_format: AdminErrors.UsernameInvalidFormat,
    invalid_type: AdminErrors.UsernameRequired,
  },
  password: {
    too_small: AdminErrors.PasswordTooShort,
    too_big: AdminErrors.PasswordTooLong,
    invalid_type: AdminErrors.PasswordRequired,
  },
  currentPassword: {
    too_small: AdminErrors.CurrentPasswordRequired,
    too_big: AdminErrors.CurrentPasswordRequired,
    invalid_type: AdminErrors.CurrentPasswordRequired,
    custom: AdminErrors.CurrentPasswordRequired,
  },
  newPassword: {
    too_small: AdminErrors.PasswordTooShort,
    too_big: AdminErrors.PasswordTooLong,
    invalid_type: AdminErrors.PasswordRequired,
  },
  language: {
    invalid_value: AdminErrors.LanguageInvalid,
    invalid_type: AdminErrors.LanguageInvalid,
  },
} as const;
