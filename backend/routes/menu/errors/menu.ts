import type { AppError } from "../../../common/returns.ts";

export const MenuErrors = {
  ClientInactive: { type: "Forbidden", code: "CLIENT_INACTIVE" },

  ClientNotFound: { type: "NotFound", code: "CLIENT_NOT_FOUND" },
  MenuNotFound: { type: "NotFound", code: "MENU_NOT_FOUND" },
} as const satisfies Record<string, AppError>;
