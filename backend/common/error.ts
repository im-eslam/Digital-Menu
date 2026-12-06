import type { AppError } from "./results.ts";

export type AppErrorType =
  | "Validation"
  | "Unauthorized"
  | "Forbidden"
  | "Conflict"
  | "NotFound"
  | "TooLarge"
  | "ServerError";

export const GLOBAL_ERRORS = {
  NotFound: { type: "NotFound", code: "GLOBAL_NOT_FOUND" },
  InternalServerError: { type: "ServerError", code: "GLOBAL_SERVER_ERROR" },
  PayloadTooLarge: { type: "TooLarge", code: "GLOBAL_PAYLOAD_TOO_LARGE" },
} as const satisfies Record<string, AppError>;
