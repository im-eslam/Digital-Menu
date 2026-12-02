import type { AppError } from "../../common/results.ts";

export const AdminErrors = {
  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
  CurrentPasswordRequired: {
    type: "Validation",
    code: "CURRENT_PASSWORD_REQUIRED",
  },
  PasswordSameAsUsername: {
    type: "Validation",
    code: "PASSWORD_SAME_AS_USERNAME",
  },

  InvalidCredentials: { type: "Unauthorized", code: "INVALID_CREDENTIALS" },
  Unauthorized: { type: "Unauthorized", code: "UNAUTHORIZED" },

  ClientInactive: { type: "Forbidden", code: "CLIENT_INACTIVE" },
  WrongCurrentPassword: { type: "Forbidden", code: "WRONG_CURRENT_PASSWORD" },

  UsernameTaken: { type: "Conflict", code: "USERNAME_TAKEN" },
} as const satisfies Record<string, AppError>;
