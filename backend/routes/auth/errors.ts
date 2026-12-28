import type { AppError } from "../../common/returns.ts";
import type { FieldErrorMap } from "../../common/validation.ts";

export const AuthErrors = {
  Unauthorized: { type: "Unauthorized", code: "UNAUTHORIZED" },
  TokenExpired: { type: "Unauthorized", code: "TOKEN_EXPIRED" },
  InvalidCredentials: { type: "Unauthorized", code: "INVALID_CREDENTIALS" },

  ClientInactive: { type: "Forbidden", code: "CLIENT_INACTIVE" },
  InsufficientPermissions: {
    type: "Forbidden",
    code: "INSUFFICIENT_PERMISSIONS",
  },

  ClientNotFound: { type: "NotFound", code: "CLIENT_NOT_FOUND" },
} as const satisfies Record<string, AppError>;

export const AuthFieldErrors = {
  UsernameRequired: { type: "Validation", code: "USERNAME_REQUIRED" },
  PasswordRequired: { type: "Validation", code: "PASSWORD_REQUIRED" },
  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
} as const satisfies Record<string, AppError>;

export const AUTH_FIELD_ERROR_MAP: FieldErrorMap = {
  username: {
    too_small: AuthFieldErrors.UsernameRequired,
    invalid_type: AuthFieldErrors.UsernameRequired,
  },
  password: {
    too_small: AuthFieldErrors.PasswordRequired,
    invalid_type: AuthFieldErrors.PasswordRequired,
  },
} as const;
