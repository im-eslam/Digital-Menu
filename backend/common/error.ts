import type { AppError } from "./results.ts";

export type AppErrorType =
  | "Validation"
  | "Unauthorized"
  | "Forbidden"
  | "NotFound"
  | "Conflict"
  | "TooLarge"
  | "ServerError"
  | "Unavailable";

export const GLOBAL_ERRORS = {
  NotFound: { type: "NotFound", code: "GLOBAL_NOT_FOUND" },
  InternalServerError: { type: "ServerError", code: "GLOBAL_SERVER_ERROR" },
} as const satisfies Record<string, AppError>;
