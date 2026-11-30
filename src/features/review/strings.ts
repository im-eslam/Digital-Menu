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
    validation: {
      required: "Please write your feedback.",
      tooShort: "Please write at least 3 characters.",
    },
    actions: {
      send: "Send feedback",
      sending: "Sending…",
    },
  },
  errors: {
    NETWORK: "No internet connection. Please check your network and try again.",
    TIMEOUT:
      "The request took too long, so we can't confirm it was sent. Close and retry only if it didn't go through.",
    UNKNOWN: "Something went wrong. Please try again.",
  } satisfies Record<ClientErrorCode, string>,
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
    validation: {
      required: "يرجى كتابة ملاحظاتك.",
      tooShort: "يجب أن تتكون رسالتك من 3 أحرف على الأقل.",
    },
    actions: {
      send: "إرسال الملاحظات",
      sending: "جارٍ الإرسال…",
    },
  },
  errors: {
    NETWORK:
      "لا يوجد اتصال بالإنترنت. يرجى التحقق من الشبكة والمحاولة مرة أخرى.",
    TIMEOUT:
      "استغرق الطلب وقتاً أطول من المتوقع، لذلك لا نستطيع التأكد من وصول ملاحظاتك. أغلق النافذة وأعد الإرسال فقط إذا لم تصل.",
    UNKNOWN: "حدث خطأ ما. يرجى المحاولة مرة أخرى.",
  },
  success: {
    title: "تم إرسال الملاحظات",
    message: "شكراً لك! نحن نقدر ملاحظاتك جداً.",
  },
};

export const strings: Localized<typeof en> = { en, ar };
