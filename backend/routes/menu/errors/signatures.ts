import type { AppError } from "../../../common/returns.ts";
import type { FieldErrorMap } from "../../../common/validation.ts";

export const MenuSignatureErrors = {
  MenuNotFound: { type: "NotFound", code: "MENU_NOT_FOUND" },
  ProductNotFound: { type: "NotFound", code: "PRODUCT_NOT_FOUND" },
  SignatureNotFound: { type: "NotFound", code: "SIGNATURE_NOT_FOUND" },

  SignatureAlreadyExists: {
    type: "Conflict",
    code: "SIGNATURE_ALREADY_EXISTS",
  },

  InvalidIds: { type: "Validation", code: "INVALID_IDS" },
} as const satisfies Record<string, AppError>;

export const MenuSignatureFieldErrors = {
  ProductIdInvalid: { type: "Validation", code: "PRODUCT_ID_INVALID" },

  NoIdsProvided: { type: "Validation", code: "NO_IDS_PROVIDED" },
  TooManyIds: { type: "Validation", code: "TOO_MANY_IDS" },

  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
} as const satisfies Record<string, AppError>;

export const MENU_SIGNATURE_FIELD_ERROR_MAP: FieldErrorMap = {
  productId: {
    invalid_type: MenuSignatureFieldErrors.ProductIdInvalid,
    custom: MenuSignatureFieldErrors.ProductIdInvalid,
  },
  productIds: {
    invalid_type: MenuSignatureErrors.InvalidIds,
    too_small: MenuSignatureFieldErrors.NoIdsProvided,
    too_big: MenuSignatureFieldErrors.TooManyIds,
    custom: MenuSignatureErrors.InvalidIds,
  },
} as const;
