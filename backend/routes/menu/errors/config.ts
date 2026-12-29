import type { AppError } from "../../../common/returns.ts";

export const MenuConfigErrors = {
  MenuNotFound: { type: "NotFound", code: "MENU_NOT_FOUND" },
} as const satisfies Record<string, AppError>;
