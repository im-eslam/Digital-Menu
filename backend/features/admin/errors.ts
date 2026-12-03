import type { AppError } from "../../common/results.ts";

export const AdminErrors = {
  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
  PasswordSameAsUsername: {
    type: "Validation",
    code: "PASSWORD_SAME_AS_USERNAME",
  },

  InvalidCredentials: { type: "Unauthorized", code: "INVALID_CREDENTIALS" },
  Unauthorized: { type: "Unauthorized", code: "UNAUTHORIZED" },

  ClientInactive: { type: "Forbidden", code: "CLIENT_INACTIVE" },
} as const satisfies Record<string, AppError>;
