import type { Localized } from "@/lib/i18n";

const en = {
  language: {
    name: "عربي",
    switchTo: "Switch language to Arabic",
  },
  footer: {
    copyright: "© {year} {name}.",
  },
  sections: {
    primary: {
      menu: { title: "Menu", hint: "Drinks, desserts & offers" },
      review: { title: "Rate your visit", hint: "Shape your next sip" },
    },
    social: {
      heading: "Follow the story",
    },
    location: {
      heading: "Find your seat",
    },
  },
};

const ar: typeof en = {
  language: {
    name: "English",
    switchTo: "تبديل اللغة إلى الإنجليزية",
  },
  footer: {
    copyright: "© {year} {name}.",
  },
  sections: {
    primary: {
      menu: { title: "القائمة", hint: "مشروبات، حلويات وعروض" },
      review: { title: "قيّم زيارتك", hint: "رأيك بيحدد فنجانك الجاي" },
    },
    social: {
      heading: "تابع الحكاية",
    },
    location: {
      heading: "لاقي قعدتك",
    },
  },
};

export const strings: Localized<typeof en> = { en, ar };
