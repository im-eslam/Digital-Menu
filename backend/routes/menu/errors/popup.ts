import type { AppError } from "../../../common/returns.ts";
import { GLOBAL_ERRORS } from "../../../common/types/global-errors.ts";
import type { FieldErrorMap } from "../../../common/validation.ts";

export const MenuPopupErrors = {
  MenuNotFound: { type: "NotFound", code: "MENU_NOT_FOUND" },

  PopupImageRequired: { type: "Validation", code: "POPUP_IMAGE_REQUIRED" },
} as const satisfies Record<string, AppError>;

export const MenuPopupFieldErrors = {
  EnabledInvalid: { type: "Validation", code: "ENABLED_INVALID" },

  TargetUrlTooLong: { type: "Validation", code: "TARGET_URL_TOO_LONG" },
  TargetUrlInvalid: { type: "Validation", code: "TARGET_URL_INVALID" },

  DelaySecondsInvalid: { type: "Validation", code: "DELAY_SECONDS_INVALID" },

  ImageRequired: { type: "Validation", code: "IMAGE_REQUIRED" },
  ImageInvalidType: { type: "Validation", code: "IMAGE_INVALID_TYPE" },

  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },
} as const satisfies Record<string, AppError>;

export const MENU_POPUP_FIELD_ERROR_MAP: FieldErrorMap = {
  enabled: {
    invalid_type: MenuPopupFieldErrors.EnabledInvalid,
  },
  targetUrl: {
    invalid_type: MenuPopupFieldErrors.TargetUrlInvalid,
    too_big: MenuPopupFieldErrors.TargetUrlTooLong,
    custom: MenuPopupFieldErrors.TargetUrlInvalid,
  },
  delaySeconds: {
    invalid_type: MenuPopupFieldErrors.DelaySecondsInvalid,
    custom: MenuPopupFieldErrors.DelaySecondsInvalid,
  },
  file: {
    invalid_type: MenuPopupFieldErrors.ImageRequired,
    too_small: MenuPopupFieldErrors.ImageRequired,
    too_big: GLOBAL_ERRORS.PayloadTooLarge,
    custom: MenuPopupFieldErrors.ImageInvalidType,
  },
} as const;
