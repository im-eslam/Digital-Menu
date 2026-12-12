import type { AppError } from "./result.ts";

export type ErrorCategory =
  | "Validation"
  | "Unauthorized"
  | "Forbidden"
  | "Conflict"
  | "NotFound"
  | "PayloadTooLarge"
  | "TooManyRequests"
  | "InternalServerError";

export const GLOBAL_ERRORS = {
  NotFound: { type: "NotFound", code: "GLOBAL_NOT_FOUND" },
  PayloadTooLarge: {
    type: "PayloadTooLarge",
    code: "GLOBAL_PAYLOAD_TOO_LARGE",
  },
  TooManyRequests: {
    type: "TooManyRequests",
    code: "GLOBAL_TOO_MANY_REQUESTS",
  },
  InternalServerError: {
    type: "InternalServerError",
    code: "GLOBAL_SERVER_ERROR",
  },
} as const satisfies Record<string, AppError>;
