import { createError } from "../../common/results.ts";

export const ReviewErrors = {
  NotFound: createError(
    "REVIEW_NOT_FOUND",
    "The requested review was not found.",
    "لم يتم العثور على الملاحظة المطلوبة."
  ),
  MessageRequired: createError(
    "REVIEW_MESSAGE_REQUIRED",
    "Please write your feedback before sending.",
    "يرجى كتابة ملاحظاتك قبل الإرسال."
  ),
  MessageLength: createError(
    "REVIEW_MESSAGE_LENGTH",
    "Feedback must be between 3 and 1000 characters.",
    "يجب أن تتراوح الرسالة بين 3 و 1000 حرف."
  ),
  NameTooLong: createError(
    "REVIEW_NAME_TOO_LONG",
    "Name cannot exceed 80 characters.",
    "لا يمكن أن يتجاوز الاسم 80 حرفاً."
  ),
  ContactTooLong: createError(
    "REVIEW_CONTACT_TOO_LONG",
    "Contact details cannot exceed 120 characters.",
    "لا يمكن أن تتجاوز بيانات التواصل 120 حرفاً."
  ),
  InvalidCharacter: createError(
    "REVIEW_INVALID_CHARACTER",
    "Submitted text contains invalid characters.",
    "يحتوي النص المرسل على رموز غير صالحة."
  ),
  InvalidId: createError(
    "REVIEW_INVALID_ID",
    "Review ID must be a positive number.",
    "معرّف الملاحظة يجب أن يكون رقماً موجباً."
  ),
  InvalidDeleteIds: createError(
    "REVIEW_INVALID_DELETE_IDS",
    "Provide between 1 and 100 valid review IDs to delete.",
    "يرجى تحديد من 1 إلى 100 ملاحظة صالحة للحذف."
  ),
  SearchTooLong: createError(
    "REVIEW_SEARCH_TOO_LONG",
    "Search query cannot exceed 120 characters.",
    "لا يمكن أن يتجاوز نص البحث 120 حرفاً."
  ),
} as const;
