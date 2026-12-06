import type { AppError } from "../../common/results.ts";
import type { FieldErrorMap } from "../../common/validation.ts";

export const AdminErrors = {
  PasswordSameAsUsername: {
    type: "Validation",
    code: "PASSWORD_SAME_AS_USERNAME",
  },

  InvalidCredentials: { type: "Unauthorized", code: "INVALID_CREDENTIALS" },
  InvalidCurrentPassword: {
    type: "Unauthorized",
    code: "INVALID_CURRENT_PASSWORD",
  },
  Unauthorized: { type: "Unauthorized", code: "UNAUTHORIZED" },
  TokenExpired: { type: "Unauthorized", code: "TOKEN_EXPIRED" },

  ClientInactive: { type: "Forbidden", code: "CLIENT_INACTIVE" },

  ClientNotFound: { type: "NotFound", code: "CLIENT_NOT_FOUND" },

  UsernameTaken: { type: "Conflict", code: "USERNAME_TAKEN" },
} as const satisfies Record<string, AppError>;

export const AdminFieldErrors = {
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

  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
} as const satisfies Record<string, AppError>;

export const ADMIN_FIELD_ERROR_MAP: FieldErrorMap = {
  username: {
    too_small: AdminFieldErrors.UsernameTooShort,
    too_big: AdminFieldErrors.UsernameTooLong,
    invalid_format: AdminFieldErrors.UsernameInvalidFormat,
    invalid_type: AdminFieldErrors.UsernameRequired,
  },
  password: {
    too_small: AdminFieldErrors.PasswordTooShort,
    too_big: AdminFieldErrors.PasswordTooLong,
    invalid_type: AdminFieldErrors.PasswordRequired,
  },
  currentPassword: {
    too_small: AdminFieldErrors.CurrentPasswordRequired,
    too_big: AdminFieldErrors.CurrentPasswordRequired,
    invalid_type: AdminFieldErrors.CurrentPasswordRequired,
    custom: AdminFieldErrors.CurrentPasswordRequired,
  },
  newPassword: {
    too_small: AdminFieldErrors.PasswordTooShort,
    too_big: AdminFieldErrors.PasswordTooLong,
    invalid_type: AdminFieldErrors.PasswordRequired,
  },
  language: {
    invalid_value: AdminFieldErrors.LanguageInvalid,
    invalid_type: AdminFieldErrors.LanguageInvalid,
  },
} as const;
