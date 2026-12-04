import type { AppError } from "../../common/results.ts";

export const MenuErrors = {
  ClientNotFound: { type: "NotFound", code: "CLIENT_NOT_FOUND" },
  ClientInactive: { type: "Forbidden", code: "CLIENT_INACTIVE" },
} as const satisfies Record<string, AppError>;
