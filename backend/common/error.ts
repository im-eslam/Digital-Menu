import type { AppError } from "./results.ts";

export type AppErrorType =
  | "Validation"
  | "NotFound"
  | "Conflict"
  | "Unauthorized"
  | "Forbidden"
  | "TooLarge"
  | "Unavailable"
  | "Failure";

export const GlobalErrors = {
  NotFound: { type: "NotFound", code: "NOT_FOUND" },
  HttpError: { type: "Failure", code: "HTTP_ERROR" },
  InternalServerError: { type: "Failure", code: "SERVER_ERROR" },
} as const satisfies Record<string, AppError>;
