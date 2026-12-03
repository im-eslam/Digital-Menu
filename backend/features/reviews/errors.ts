import type { AppError } from "../../common/results.ts";

export const ReviewErrors = {
  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
  ClientInactive: { type: "Forbidden", code: "CLIENT_INACTIVE" },
  NotFound: { type: "NotFound", code: "REVIEW_NOT_FOUND" },
  PayloadTooLarge: { type: "TooLarge", code: "PAYLOAD_TOO_LARGE" },
} as const satisfies Record<string, AppError>;
