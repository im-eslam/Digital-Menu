import type { AppError } from "../../../common/returns.ts";
import type { FieldErrorMap } from "../../../common/validation.ts";

export const MenuCategoryErrors = {
  MenuNotFound: { type: "NotFound", code: "MENU_NOT_FOUND" },
  CategoryNotFound: { type: "NotFound", code: "CATEGORY_NOT_FOUND" },

  CategoryNameTaken: { type: "Conflict", code: "CATEGORY_NAME_TAKEN" },

  InvalidIds: { type: "Validation", code: "INVALID_IDS" },
} as const satisfies Record<string, AppError>;

export const MenuCategoryFieldErrors = {
  NameEnRequired: { type: "Validation", code: "NAME_EN_REQUIRED" },
  NameEnTooShort: { type: "Validation", code: "NAME_EN_TOO_SHORT" },
  NameEnTooLong: { type: "Validation", code: "NAME_EN_TOO_LONG" },

  NameArRequired: { type: "Validation", code: "NAME_AR_REQUIRED" },
  NameArTooShort: { type: "Validation", code: "NAME_AR_TOO_SHORT" },
  NameArTooLong: { type: "Validation", code: "NAME_AR_TOO_LONG" },

  NoIdsProvided: { type: "Validation", code: "NO_IDS_PROVIDED" },
  TooManyIds: { type: "Validation", code: "TOO_MANY_IDS" },

  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
} as const satisfies Record<string, AppError>;

export const MENU_CATEGORY_FIELD_ERROR_MAP: FieldErrorMap = {
  nameEn: {
    invalid_type: MenuCategoryFieldErrors.NameEnRequired,
    too_small: MenuCategoryFieldErrors.NameEnTooShort,
    too_big: MenuCategoryFieldErrors.NameEnTooLong,
  },
  nameAr: {
    invalid_type: MenuCategoryFieldErrors.NameArRequired,
    too_small: MenuCategoryFieldErrors.NameArTooShort,
    too_big: MenuCategoryFieldErrors.NameArTooLong,
  },
  ids: {
    invalid_type: MenuCategoryErrors.InvalidIds,
    too_small: MenuCategoryFieldErrors.NoIdsProvided,
    too_big: MenuCategoryFieldErrors.TooManyIds,
    custom: MenuCategoryErrors.InvalidIds,
  },
} as const;
