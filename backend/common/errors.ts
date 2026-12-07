import type { AppError } from "./results.ts";

export type AppErrorType =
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
  InternalServerError: { type: "ServerError", code: "GLOBAL_SERVER_ERROR" },
  PayloadTooLarge: { type: "TooLarge", code: "GLOBAL_PAYLOAD_TOO_LARGE" },
  TooManyRequests: {
    type: "TooManyRequests",
    code: "GLOBAL_TOO_MANY_REQUESTS",
  },
} as const satisfies Record<string, AppError>;
