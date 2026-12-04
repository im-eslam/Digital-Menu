import type { AppError } from "../../common/results.ts";
import type { FieldErrorMap } from "../../common/validation.ts";

export const ReviewErrors = {
  MessageRequired: { type: "Validation", code: "MESSAGE_REQUIRED" },
  MessageTooShort: { type: "Validation", code: "MESSAGE_TOO_SHORT" },
  MessageTooLong: { type: "Validation", code: "MESSAGE_TOO_LONG" },

  NameTooLong: { type: "Validation", code: "NAME_TOO_LONG" },
  ContactTooLong: { type: "Validation", code: "CONTACT_TOO_LONG" },
  SearchTooLong: { type: "Validation", code: "SEARCH_TOO_LONG" },

  NoIdsProvided: { type: "Validation", code: "NO_IDS_PROVIDED" },
  TooManyIds: { type: "Validation", code: "TOO_MANY_IDS" },

  InvalidInput: { type: "Validation", code: "INVALID_INPUT" },

  ClientInactive: { type: "Forbidden", code: "CLIENT_INACTIVE" },

  ClientNotFound: { type: "NotFound", code: "CLIENT_NOT_FOUND" },
  ReviewNotFound: { type: "NotFound", code: "REVIEW_NOT_FOUND" },
} as const satisfies Record<string, AppError>;

export const REVIEW_FIELD_ERROR_MAP: FieldErrorMap = {
  message: {
    too_small: ReviewErrors.MessageTooShort,
    too_big: ReviewErrors.MessageTooLong,
    invalid_type: ReviewErrors.MessageRequired,
  },
  name: {
    too_big: ReviewErrors.NameTooLong,
  },
  contact: {
    too_big: ReviewErrors.ContactTooLong,
  },
  q: {
    too_big: ReviewErrors.SearchTooLong,
  },
  ids: {
    too_small: ReviewErrors.NoIdsProvided,
    too_big: ReviewErrors.TooManyIds,
  },
  id: {
    invalid_type: ReviewErrors.InvalidInput,
    too_small: ReviewErrors.InvalidInput,
    too_big: ReviewErrors.InvalidInput,
  },
} as const;
