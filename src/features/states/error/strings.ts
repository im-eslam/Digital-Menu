import type { Localized } from "@/lib/i18n";

const en = {
  title: "Something went wrong",
  description: "We couldn't load this page. Try reloading.",
  retry: "Try again",
};

const ar: typeof en = {
  title: "حدث خطأ ما",
  description: "تعذّر تحميل الصفحة. حاول إعادة التحميل.",
  retry: "حاول مرة أخرى",
};

export const strings: Localized<typeof en> = { en, ar };
