import { GLOBAL_ERRORS } from "../../common/errors.ts";
import type { AppError } from "../../common/results.ts";
import type { FieldErrorMap } from "../../common/validation.ts";

export const MenuErrors = {
  ClientInactive: { type: "Forbidden", code: "CLIENT_INACTIVE" },

  PopupImageRequired: { type: "Validation", code: "POPUP_IMAGE_REQUIRED" },
  DiscountExceedsPrice: { type: "Validation", code: "DISCOUNT_EXCEEDS_PRICE" },
  InvalidIds: { type: "Validation", code: "INVALID_IDS" },
  CannotRelateSelf: { type: "Validation", code: "CANNOT_RELATE_SELF" },
  ImageInvalid: { type: "Validation", code: "IMAGE_INVALID" },

  ClientNotFound: { type: "NotFound", code: "CLIENT_NOT_FOUND" },
  MenuNotFound: { type: "NotFound", code: "MENU_NOT_FOUND" },
  CategoryNotFound: { type: "NotFound", code: "CATEGORY_NOT_FOUND" },
  ProductNotFound: { type: "NotFound", code: "PRODUCT_NOT_FOUND" },
  PriceOptionNotFound: { type: "NotFound", code: "PRICE_OPTION_NOT_FOUND" },
  AddonNotFound: { type: "NotFound", code: "ADDON_NOT_FOUND" },
  RelatedProductNotFound: {
    type: "NotFound",
    code: "RELATED_PRODUCT_NOT_FOUND",
  },
  SignatureNotFound: { type: "NotFound", code: "SIGNATURE_NOT_FOUND" },
  PairingNotFound: { type: "NotFound", code: "PAIRING_NOT_FOUND" },
  PairingItemNotFound: { type: "NotFound", code: "PAIRING_ITEM_NOT_FOUND" },

  AddonAlreadyLinked: { type: "Conflict", code: "ADDON_ALREADY_LINKED" },
  RelatedProductAlreadyExists: {
    type: "Conflict",
    code: "RELATED_PRODUCT_ALREADY_EXISTS",
  },
  SignatureAlreadyExists: {
    type: "Conflict",
    code: "SIGNATURE_ALREADY_EXISTS",
  },
  PairingItemAlreadyExists: {
    type: "Conflict",
    code: "PAIRING_ITEM_ALREADY_EXISTS",
  },
} as const satisfies Record<string, AppError>;

export const MenuFieldErrors = {
  CurrencyRequired: { type: "Validation", code: "CURRENCY_REQUIRED" },
  CurrencyTooLong: { type: "Validation", code: "CURRENCY_TOO_LONG" },
  PopupEnabledInvalid: { type: "Validation", code: "POPUP_ENABLED_INVALID" },
  PopupImageTooLong: { type: "Validation", code: "POPUP_IMAGE_TOO_LONG" },
  PopupDelayInvalid: { type: "Validation", code: "POPUP_DELAY_INVALID" },

  ImageRequired: { type: "Validation", code: "IMAGE_REQUIRED" },
  ImageInvalidType: { type: "Validation", code: "IMAGE_INVALID_TYPE" },

  NameEnRequired: { type: "Validation", code: "NAME_EN_REQUIRED" },
  NameEnTooLong: { type: "Validation", code: "NAME_EN_TOO_LONG" },
  NameArRequired: { type: "Validation", code: "NAME_AR_REQUIRED" },
  NameArTooLong: { type: "Validation", code: "NAME_AR_TOO_LONG" },

  DescriptionEnTooLong: {
    type: "Validation",
    code: "DESCRIPTION_EN_TOO_LONG",
  },
  DescriptionArTooLong: {
    type: "Validation",
    code: "DESCRIPTION_AR_TOO_LONG",
  },

  CategoryIdRequired: { type: "Validation", code: "CATEGORY_ID_REQUIRED" },
  ProductIdRequired: { type: "Validation", code: "PRODUCT_ID_REQUIRED" },
  RelatedProductIdRequired: {
    type: "Validation",
    code: "RELATED_PRODUCT_ID_REQUIRED",
  },
  AddonIdRequired: { type: "Validation", code: "ADDON_ID_REQUIRED" },

  IsSinglePriceRequired: {
    type: "Validation",
    code: "IS_SINGLE_PRICE_REQUIRED",
  },
  AvailabilityInvalid: { type: "Validation", code: "AVAILABILITY_INVALID" },
  BadgeInvalid: { type: "Validation", code: "BADGE_INVALID" },

  PriceRequired: { type: "Validation", code: "PRICE_REQUIRED" },
  PriceInvalid: { type: "Validation", code: "PRICE_INVALID" },
  DiscountInvalid: { type: "Validation", code: "DISCOUNT_INVALID" },

  ItemsRequired: { type: "Validation", code: "ITEMS_REQUIRED" },
  TooFewItems: { type: "Validation", code: "TOO_FEW_ITEMS" },

  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
} as const satisfies Record<string, AppError>;

export const MENU_FIELD_ERROR_MAP: FieldErrorMap = {
  currency: {
    invalid_type: MenuFieldErrors.CurrencyRequired,
    too_small: MenuFieldErrors.CurrencyRequired,
    too_big: MenuFieldErrors.CurrencyTooLong,
  },
  popupEnabled: {
    invalid_type: MenuFieldErrors.PopupEnabledInvalid,
  },
  popupImage: {
    too_big: MenuFieldErrors.PopupImageTooLong,
  },
  popupDelaySeconds: {
    invalid_type: MenuFieldErrors.PopupDelayInvalid,
    custom: MenuFieldErrors.PopupDelayInvalid,
  },
  file: {
    invalid_type: MenuFieldErrors.ImageRequired,
    too_small: MenuFieldErrors.ImageRequired,
    too_big: GLOBAL_ERRORS.PayloadTooLarge,
    custom: MenuFieldErrors.ImageInvalidType,
  },
  nameEn: {
    invalid_type: MenuFieldErrors.NameEnRequired,
    too_small: MenuFieldErrors.NameEnRequired,
    too_big: MenuFieldErrors.NameEnTooLong,
  },
  nameAr: {
    invalid_type: MenuFieldErrors.NameArRequired,
    too_small: MenuFieldErrors.NameArRequired,
    too_big: MenuFieldErrors.NameArTooLong,
  },
  descriptionEn: {
    too_big: MenuFieldErrors.DescriptionEnTooLong,
  },
  descriptionAr: {
    too_big: MenuFieldErrors.DescriptionArTooLong,
  },
  categoryId: {
    invalid_type: MenuFieldErrors.CategoryIdRequired,
  },
  productId: {
    invalid_type: MenuFieldErrors.ProductIdRequired,
  },
  relatedProductId: {
    invalid_type: MenuFieldErrors.RelatedProductIdRequired,
  },
  addonId: {
    invalid_type: MenuFieldErrors.AddonIdRequired,
  },
  isSinglePrice: {
    invalid_type: MenuFieldErrors.IsSinglePriceRequired,
  },
  availability: {
    invalid_value: MenuFieldErrors.AvailabilityInvalid,
    invalid_type: MenuFieldErrors.AvailabilityInvalid,
  },
  badge: {
    invalid_value: MenuFieldErrors.BadgeInvalid,
    invalid_type: MenuFieldErrors.BadgeInvalid,
  },
  price: {
    invalid_type: MenuFieldErrors.PriceRequired,
    custom: MenuFieldErrors.PriceInvalid,
  },
  discount: {
    invalid_type: MenuFieldErrors.DiscountInvalid,
    custom: MenuFieldErrors.DiscountInvalid,
  },
  items: {
    invalid_type: MenuFieldErrors.ItemsRequired,
    too_small: MenuFieldErrors.TooFewItems,
  },
} as const;
