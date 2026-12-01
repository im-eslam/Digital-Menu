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
  Validation: { type: "Validation", code: "VALIDATION_ERROR" },
  Unauthorized: { type: "Unauthorized", code: "UNAUTHORIZED" },
  Forbidden: { type: "Forbidden", code: "FORBIDDEN" },
  NotFound: { type: "NotFound", code: "NOT_FOUND" },
  PayloadTooLarge: { type: "TooLarge", code: "PAYLOAD_TOO_LARGE" },
  HttpError: { type: "Failure", code: "HTTP_ERROR" },
  InternalServerError: { type: "Failure", code: "SERVER_ERROR" },
} as const satisfies Record<string, AppError>;
