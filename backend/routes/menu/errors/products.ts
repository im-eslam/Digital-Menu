import type { AppError } from "../../../common/returns.ts";
import { GLOBAL_ERRORS } from "../../../common/types/global-errors.ts";
import type { FieldErrorMap } from "../../../common/validation.ts";

export const MenuProductErrors = {
  MenuNotFound: { type: "NotFound", code: "MENU_NOT_FOUND" },
  ProductNotFound: { type: "NotFound", code: "PRODUCT_NOT_FOUND" },
  CategoryNotFound: { type: "NotFound", code: "CATEGORY_NOT_FOUND" },
  PriceNotFound: { type: "NotFound", code: "PRICE_NOT_FOUND" },
  AddonNotFound: { type: "NotFound", code: "ADDON_NOT_FOUND" },
  RelatedProductNotFound: {
    type: "NotFound",
    code: "RELATED_PRODUCT_NOT_FOUND",
  },

  CannotRelateSelf: { type: "Validation", code: "CANNOT_RELATE_SELF" },
  InvalidIds: { type: "Validation", code: "INVALID_IDS" },
} as const satisfies Record<string, AppError>;

export const MenuProductFieldErrors = {
  CategoryIdInvalid: { type: "Validation", code: "CATEGORY_ID_INVALID" },

  NameEnRequired: { type: "Validation", code: "NAME_EN_REQUIRED" },
  NameEnTooShort: { type: "Validation", code: "NAME_EN_TOO_SHORT" },
  NameEnTooLong: { type: "Validation", code: "NAME_EN_TOO_LONG" },

  NameArRequired: { type: "Validation", code: "NAME_AR_REQUIRED" },
  NameArTooShort: { type: "Validation", code: "NAME_AR_TOO_SHORT" },
  NameArTooLong: { type: "Validation", code: "NAME_AR_TOO_LONG" },

  DescriptionEnInvalid: { type: "Validation", code: "DESCRIPTION_EN_INVALID" },
  DescriptionEnTooLong: { type: "Validation", code: "DESCRIPTION_EN_TOO_LONG" },

  DescriptionArInvalid: { type: "Validation", code: "DESCRIPTION_AR_INVALID" },
  DescriptionArTooLong: { type: "Validation", code: "DESCRIPTION_AR_TOO_LONG" },

  IsAvailableInvalid: { type: "Validation", code: "IS_AVAILABLE_INVALID" },
  BadgeInvalid: { type: "Validation", code: "BADGE_INVALID" },

  PricesInvalid: { type: "Validation", code: "PRICES_INVALID" },
  AddonsInvalid: { type: "Validation", code: "ADDONS_INVALID" },
  RelatedInvalid: { type: "Validation", code: "RELATED_INVALID" },

  ImageRequired: { type: "Validation", code: "IMAGE_REQUIRED" },
  ImageInvalidType: { type: "Validation", code: "IMAGE_INVALID_TYPE" },

  NoIdsProvided: { type: "Validation", code: "NO_IDS_PROVIDED" },
  TooManyIds: { type: "Validation", code: "TOO_MANY_IDS" },

  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
} as const satisfies Record<string, AppError>;

export const MENU_PRODUCT_FIELD_ERROR_MAP: FieldErrorMap = {
  categoryId: {
    invalid_type: MenuProductFieldErrors.CategoryIdInvalid,
    invalid_union: MenuProductFieldErrors.CategoryIdInvalid,
    custom: MenuProductFieldErrors.CategoryIdInvalid,
  },
  nameEn: {
    invalid_type: MenuProductFieldErrors.NameEnRequired,
    too_small: MenuProductFieldErrors.NameEnTooShort,
    too_big: MenuProductFieldErrors.NameEnTooLong,
  },
  nameAr: {
    invalid_type: MenuProductFieldErrors.NameArRequired,
    too_small: MenuProductFieldErrors.NameArTooShort,
    too_big: MenuProductFieldErrors.NameArTooLong,
  },
  descriptionEn: {
    invalid_type: MenuProductFieldErrors.DescriptionEnInvalid,
    too_big: MenuProductFieldErrors.DescriptionEnTooLong,
  },
  descriptionAr: {
    invalid_type: MenuProductFieldErrors.DescriptionArInvalid,
    too_big: MenuProductFieldErrors.DescriptionArTooLong,
  },
  isAvailable: {
    invalid_type: MenuProductFieldErrors.IsAvailableInvalid,
  },
  badge: {
    invalid_type: MenuProductFieldErrors.BadgeInvalid,
    invalid_value: MenuProductFieldErrors.BadgeInvalid,
    invalid_union: MenuProductFieldErrors.BadgeInvalid,
  },
  prices: {
    invalid_type: MenuProductFieldErrors.PricesInvalid,
    too_small: MenuProductFieldErrors.PricesInvalid,
    too_big: MenuProductFieldErrors.PricesInvalid,
    custom: MenuProductFieldErrors.PricesInvalid,
    unrecognized_keys: MenuProductFieldErrors.PricesInvalid,
  },
  addons: {
    invalid_type: MenuProductFieldErrors.AddonsInvalid,
    too_big: MenuProductFieldErrors.AddonsInvalid,
    custom: MenuProductFieldErrors.AddonsInvalid,
    unrecognized_keys: MenuProductFieldErrors.AddonsInvalid,
  },
  related: {
    invalid_type: MenuProductFieldErrors.RelatedInvalid,
    too_big: MenuProductFieldErrors.RelatedInvalid,
    custom: MenuProductFieldErrors.RelatedInvalid,
  },
  file: {
    invalid_type: MenuProductFieldErrors.ImageRequired,
    too_small: MenuProductFieldErrors.ImageRequired,
    too_big: GLOBAL_ERRORS.PayloadTooLarge,
    custom: MenuProductFieldErrors.ImageInvalidType,
  },
  ids: {
    invalid_type: MenuProductErrors.InvalidIds,
    too_small: MenuProductFieldErrors.NoIdsProvided,
    too_big: MenuProductFieldErrors.TooManyIds,
    custom: MenuProductErrors.InvalidIds,
  },
} as const;
