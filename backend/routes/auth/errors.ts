import type { AppError } from "../../common/returns.ts";
import type { FieldErrorMap } from "../../common/validation.ts";
import { UserFieldErrors } from "../users/errors.ts";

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

export const AUTH_FIELD_ERROR_MAP: FieldErrorMap = {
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
} as const;
