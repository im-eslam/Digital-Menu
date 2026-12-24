import type { AppError } from "../../../common/returns.ts";
import type { FieldErrorMap } from "../../../common/validation.ts";

export const MenuAddonErrors = {
  MenuNotFound: { type: "NotFound", code: "MENU_NOT_FOUND" },
  AddonNotFound: { type: "NotFound", code: "ADDON_NOT_FOUND" },

  AddonNameTaken: { type: "Conflict", code: "ADDON_NAME_TAKEN" },

  InvalidIds: { type: "Validation", code: "INVALID_IDS" },
} as const satisfies Record<string, AppError>;

export const MenuAddonFieldErrors = {
  NameEnRequired: { type: "Validation", code: "NAME_EN_REQUIRED" },
  NameEnTooShort: { type: "Validation", code: "NAME_EN_TOO_SHORT" },
  NameEnTooLong: { type: "Validation", code: "NAME_EN_TOO_LONG" },

  NameArRequired: { type: "Validation", code: "NAME_AR_REQUIRED" },
  NameArTooShort: { type: "Validation", code: "NAME_AR_TOO_SHORT" },
  NameArTooLong: { type: "Validation", code: "NAME_AR_TOO_LONG" },

  PriceRequired: { type: "Validation", code: "PRICE_REQUIRED" },
  PriceInvalid: { type: "Validation", code: "PRICE_INVALID" },
  IsAvailableInvalid: { type: "Validation", code: "IS_AVAILABLE_INVALID" },

  NoIdsProvided: { type: "Validation", code: "NO_IDS_PROVIDED" },
  TooManyIds: { type: "Validation", code: "TOO_MANY_IDS" },

  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
} as const satisfies Record<string, AppError>;

export const MENU_ADDON_FIELD_ERROR_MAP: FieldErrorMap = {
  nameEn: {
    invalid_type: MenuAddonFieldErrors.NameEnRequired,
    too_small: MenuAddonFieldErrors.NameEnTooShort,
    too_big: MenuAddonFieldErrors.NameEnTooLong,
  },
  nameAr: {
    invalid_type: MenuAddonFieldErrors.NameArRequired,
    too_small: MenuAddonFieldErrors.NameArTooShort,
    too_big: MenuAddonFieldErrors.NameArTooLong,
  },
  price: {
    invalid_type: MenuAddonFieldErrors.PriceRequired,
    custom: MenuAddonFieldErrors.PriceInvalid,
  },
  isAvailable: {
    invalid_type: MenuAddonFieldErrors.IsAvailableInvalid,
  },
  ids: {
    invalid_type: MenuAddonErrors.InvalidIds,
    too_small: MenuAddonFieldErrors.NoIdsProvided,
    too_big: MenuAddonFieldErrors.TooManyIds,
    custom: MenuAddonErrors.InvalidIds,
  },
} as const;
