import type { AppError } from "../../common/returns.ts";
import type { FieldErrorMap } from "../../common/validation.ts";

export const UserErrors = {
  Unauthorized: { type: "Unauthorized", code: "UNAUTHORIZED" },
  TokenExpired: { type: "Unauthorized", code: "TOKEN_EXPIRED" },
  InvalidCredentials: { type: "Unauthorized", code: "INVALID_CREDENTIALS" },
  InvalidCurrentPassword: {
    type: "Unauthorized",
    code: "INVALID_CURRENT_PASSWORD",
  },

  ClientInactive: { type: "Forbidden", code: "CLIENT_INACTIVE" },
  InsufficientPermissions: {
    type: "Forbidden",
    code: "INSUFFICIENT_PERMISSIONS",
  },
  PermissionEscalation: {
    type: "Forbidden",
    code: "PERMISSION_ESCALATION",
  },
  CannotDeleteSelf: {
    type: "Forbidden",
    code: "CANNOT_DELETE_SELF",
  },

  ClientNotFound: { type: "NotFound", code: "CLIENT_NOT_FOUND" },
  UserNotFound: { type: "NotFound", code: "USER_NOT_FOUND" },

  UsernameTaken: { type: "Conflict", code: "USERNAME_TAKEN" },
} as const satisfies Record<string, AppError>;

export const UserFieldErrors = {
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
  PermissionsInvalid: { type: "Validation", code: "PERMISSIONS_INVALID" },

  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
} as const satisfies Record<string, AppError>;

export const USER_FIELD_ERROR_MAP: FieldErrorMap = {
  username: {
    too_small: UserFieldErrors.UsernameTooShort,
    too_big: UserFieldErrors.UsernameTooLong,
    invalid_format: UserFieldErrors.UsernameInvalidFormat,
    invalid_type: UserFieldErrors.UsernameRequired,
  },
  password: {
    too_small: UserFieldErrors.PasswordTooShort,
    too_big: UserFieldErrors.PasswordTooLong,
    invalid_type: UserFieldErrors.PasswordRequired,
  },
  currentPassword: {
    too_small: UserFieldErrors.CurrentPasswordRequired,
    too_big: UserFieldErrors.CurrentPasswordRequired,
    invalid_type: UserFieldErrors.CurrentPasswordRequired,
    custom: UserFieldErrors.CurrentPasswordRequired,
  },
  newPassword: {
    too_small: UserFieldErrors.PasswordTooShort,
    too_big: UserFieldErrors.PasswordTooLong,
    invalid_type: UserFieldErrors.PasswordRequired,
  },
  language: {
    invalid_value: UserFieldErrors.LanguageInvalid,
    invalid_type: UserFieldErrors.LanguageInvalid,
  },
  permissions: {
    invalid_type: UserFieldErrors.PermissionsInvalid,
    too_small: UserFieldErrors.PermissionsInvalid,
    too_big: UserFieldErrors.PermissionsInvalid,
  },
} as const;
