import type { AppError } from "../../../common/returns.ts";
import type { FieldErrorMap } from "../../../common/validation.ts";

export const MenuConfigErrors = {
  MenuNotFound: { type: "NotFound", code: "MENU_NOT_FOUND" },
  MenuAlreadyExists: { type: "Conflict", code: "MENU_ALREADY_EXISTS" },
} as const satisfies Record<string, AppError>;

export const MenuConfigFieldErrors = {
  CurrencyRequired: { type: "Validation", code: "CURRENCY_REQUIRED" },
  CurrencyTooShort: { type: "Validation", code: "CURRENCY_TOO_SHORT" },
  CurrencyTooLong: { type: "Validation", code: "CURRENCY_TOO_LONG" },

  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
} as const satisfies Record<string, AppError>;

export const MENU_CONFIG_FIELD_ERROR_MAP: FieldErrorMap = {
  currency: {
    invalid_type: MenuConfigFieldErrors.CurrencyRequired,
    too_small: MenuConfigFieldErrors.CurrencyTooShort,
    too_big: MenuConfigFieldErrors.CurrencyTooLong,
  },
} as const;
