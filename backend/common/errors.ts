import type { AppError } from "./result.ts";

export type ErrorCategory =
  | "Validation"
  | "Unauthorized"
  | "Forbidden"
  | "Conflict"
  | "NotFound"
  | "TooLarge"
  | "TooManyRequests"
  | "ServerError";

export const GLOBAL_ERRORS = {
  NotFound: { type: "NotFound", code: "GLOBAL_NOT_FOUND" },
  PayloadTooLarge: { type: "TooLarge", code: "GLOBAL_PAYLOAD_TOO_LARGE" },
  TooManyRequests: {
    type: "TooManyRequests",
    code: "GLOBAL_TOO_MANY_REQUESTS",
  },
  InternalServerError: { type: "ServerError", code: "GLOBAL_SERVER_ERROR" },
} as const satisfies Record<string, AppError>;
