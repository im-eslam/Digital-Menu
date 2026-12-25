import type { AppError } from "../../../common/returns.ts";
import type { FieldErrorMap } from "../../../common/validation.ts";

export const MenuPairingErrors = {
  MenuNotFound: { type: "NotFound", code: "MENU_NOT_FOUND" },
  PairingNotFound: { type: "NotFound", code: "PAIRING_NOT_FOUND" },
  ProductNotFound: { type: "NotFound", code: "PRODUCT_NOT_FOUND" },

  DiscountExceedsPrice: { type: "Validation", code: "DISCOUNT_EXCEEDS_PRICE" },
  InvalidIds: { type: "Validation", code: "INVALID_IDS" },
} as const satisfies Record<string, AppError>;

export const MenuPairingFieldErrors = {
  PriceRequired: { type: "Validation", code: "PRICE_REQUIRED" },
  PriceInvalid: { type: "Validation", code: "PRICE_INVALID" },

  DiscountInvalid: { type: "Validation", code: "DISCOUNT_INVALID" },

  ItemsInvalid: { type: "Validation", code: "ITEMS_INVALID" },

  NoIdsProvided: { type: "Validation", code: "NO_IDS_PROVIDED" },
  TooManyIds: { type: "Validation", code: "TOO_MANY_IDS" },

  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
} as const satisfies Record<string, AppError>;

export const MENU_PAIRING_FIELD_ERROR_MAP: FieldErrorMap = {
  price: {
    invalid_type: MenuPairingFieldErrors.PriceRequired,
    custom: MenuPairingFieldErrors.PriceInvalid,
  },
  discount: {
    invalid_type: MenuPairingFieldErrors.DiscountInvalid,
    too_small: MenuPairingFieldErrors.DiscountInvalid,
    too_big: MenuPairingFieldErrors.DiscountInvalid,
    custom: MenuPairingErrors.DiscountExceedsPrice,
  },
  items: {
    invalid_type: MenuPairingFieldErrors.ItemsInvalid,
    too_small: MenuPairingFieldErrors.ItemsInvalid,
    too_big: MenuPairingFieldErrors.ItemsInvalid,
    custom: MenuPairingFieldErrors.ItemsInvalid,
    unrecognized_keys: MenuPairingFieldErrors.ItemsInvalid,
  },
  ids: {
    invalid_type: MenuPairingErrors.InvalidIds,
    too_small: MenuPairingFieldErrors.NoIdsProvided,
    too_big: MenuPairingFieldErrors.TooManyIds,
    custom: MenuPairingErrors.InvalidIds,
  },
} as const;
