import type { ClientErrorCode } from "@/lib/api";
import type { Localized } from "@/lib/i18n";

const en = {
  common: {
    close: "Close",
  },
  drawer: {
    title: "How was it?",
    description: "Submit your review or share feedback.",
  },
  choices: {
    google: {
      title: "Loved it!",
      hint: "Share your experience",
    },
    note: {
      title: "I have a suggestion",
      hint: "Help us improve",
    },
  },
  form: {
    fields: {
      message: { label: "How can we make it better?" },
      name: { label: "Name (optional)" },
      contact: { label: "Phone or email (optional)" },
    },
    actions: {
      send: "Send feedback",
      sending: "Sending…",
    },
  },
  errors: {
    NETWORK: "No internet connection. Check your network and try again.",
    TIMEOUT:
      "The request took too long. Close and retry only if your feedback did not go through.",
    UNKNOWN: "Something went wrong. Please try again.",
    VALIDATION_ERROR: "Check your input and try again.",
    PAYLOAD_TOO_LARGE: "Your message is too large. Shorten it and try again.",
    CLIENT_NOT_FOUND: "This cafe could not be identified.",
    REVIEW_MESSAGE_REQUIRED: "Write your feedback before sending.",
    REVIEW_MESSAGE_LENGTH: "Feedback must be between 3 and 1000 characters.",
    REVIEW_NAME_TOO_LONG: "Name must be 80 characters or fewer.",
    REVIEW_CONTACT_TOO_LONG: "Contact info must be 120 characters or fewer.",
    REVIEW_INVALID_CHARACTER: "Remove unsupported characters and try again.",
  } satisfies Record<ClientErrorCode, string> & Record<string, string>,
  success: {
    title: "Feedback sent",
    message: "Thank you! We truly value your thoughts.",
  },
};

const ar: typeof en = {
  common: {
    close: "إغلاق",
  },
  drawer: {
    title: "كيف كانت تجربتك؟",
    description: "أرسل تقييمك أو شارك ملاحظاتك.",
  },
  choices: {
    google: {
      title: "كل شيء كان رائعاً!",
      hint: "شارك تجربتك",
    },
    note: {
      title: "لدي بعض الملاحظات",
      hint: "ساعدنا لنقدم لك الأفضل",
    },
  },
  form: {
    fields: {
      message: { label: "كيف يمكننا التحسن؟" },
      name: { label: "الاسم (اختياري)" },
      contact: { label: "الهاتف أو البريد (اختياري)" },
    },
    actions: {
      send: "إرسال الملاحظات",
      sending: "جارٍ الإرسال…",
    },
  },
  errors: {
    NETWORK: "لا يوجد اتصال بالإنترنت. تحقق من الشبكة وحاول مرة أخرى.",
    TIMEOUT:
      "استغرق الطلب وقتاً أطول من المتوقع. أغلق النافذة وأعد المحاولة فقط إذا لم تصل ملاحظاتك.",
    UNKNOWN: "حدث خطأ ما. حاول مرة أخرى.",
    VALIDATION_ERROR: "راجع البيانات المدخلة وحاول مرة أخرى.",
    PAYLOAD_TOO_LARGE: "الرسالة كبيرة جداً. اختصرها وحاول مرة أخرى.",
    CLIENT_NOT_FOUND: "تعذّر تحديد هذا المكان.",
    REVIEW_MESSAGE_REQUIRED: "اكتب ملاحظاتك قبل الإرسال.",
    REVIEW_MESSAGE_LENGTH: "يجب أن تكون الرسالة بين 3 و 1000 حرف.",
    REVIEW_NAME_TOO_LONG: "الاسم يجب ألا يتجاوز 80 حرفاً.",
    REVIEW_CONTACT_TOO_LONG: "بيانات التواصل يجب ألا تتجاوز 120 حرفاً.",
    REVIEW_INVALID_CHARACTER: "الرسالة تحتوي على رموز غير صالحة.",
  },
  success: {
    title: "تم إرسال الملاحظات",
    message: "شكراً لك! نحن نقدر ملاحظاتك جداً.",
  },
};

export const strings: Localized<typeof en> = { en, ar };
