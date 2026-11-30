import type { Localized } from "@/lib/i18n";
import {
  asLocalized,
  asOptionalBoolean,
  asOptionalString,
  asPositiveNumber,
  asRecord,
  asString,
  failConfig,
} from "@/lib/validate";

export type SocialPlatform =
  | "instagram"
  | "tiktok"
  | "facebook"
  | "x"
  | "whatsapp"
  | "snapchat"
  | "youtube"
  | "website";

export type LandingBackground =
  | {
      kind: "tile";
      colors: {
        base: string;
        surface: string;
        border: string;
        tint: string;
        primary: string;
      };
    }
  | {
      kind: "solid";
      color: string;
    }
  | {
      kind: "image";
      url: string;
      base: string;
      overlayOpacity?: number;
    };

export interface LandingSocial {
  platform: SocialPlatform;
  label: Localized<string>;
  handle?: string;
  url: string;
}

export interface LandingLocation {
  title: Localized<string>;
  hint?: Localized<string>;
  mapsUrl: string;
}

export interface LandingConfig {
  name: string;
  logo: {
    src: string;
    width: number;
    height: number;
  };
  tagline: Localized<{ lead: string; emphasis: string }>;
  footerStory: Localized<{ lead: string; emphasis: string }>;
  background: LandingBackground;
  showMenuCard: boolean;
  showReviewCard: boolean;
  headings?: {
    social?: Localized<string>;
    location?: Localized<string>;
  };
  socials: LandingSocial[];
  locations: LandingLocation[];
}

const PLATFORMS = new Set<SocialPlatform>([
  "instagram",
  "tiktok",
  "facebook",
  "x",
  "whatsapp",
  "snapchat",
  "youtube",
  "website",
]);

function parseStory(
  value: unknown,
  path: string
): Localized<{ lead: string; emphasis: string }> {
  const obj = asRecord(value, path);
  const en = asRecord(obj.en, `${path}.en`);
  const ar = asRecord(obj.ar, `${path}.ar`);
  return {
    en: {
      lead: asString(en.lead, `${path}.en.lead`),
      emphasis: asString(en.emphasis, `${path}.en.emphasis`),
    },
    ar: {
      lead: asString(ar.lead, `${path}.ar.lead`),
      emphasis: asString(ar.emphasis, `${path}.ar.emphasis`),
    },
  };
}

function parseBackground(value: unknown, path: string): LandingBackground {
  const obj = asRecord(value, path);
  if (obj.kind === "tile") {
    const c = asRecord(obj.colors, `${path}.colors`);
    return {
      kind: "tile",
      colors: {
        base: asString(c.base, `${path}.colors.base`),
        surface: asString(c.surface, `${path}.colors.surface`),
        border: asString(c.border, `${path}.colors.border`),
        tint: asString(c.tint, `${path}.colors.tint`),
        primary: asString(c.primary, `${path}.colors.primary`),
      },
    };
  }
  if (obj.kind === "solid") {
    return { kind: "solid", color: asString(obj.color, `${path}.color`) };
  }
  if (obj.kind === "image") {
    const opacity = obj.overlayOpacity;
    if (
      opacity !== undefined &&
      (typeof opacity !== "number" || opacity < 0 || opacity > 1)
    ) {
      failConfig(`${path}.overlayOpacity`, "a number between 0 and 1");
    }
    return {
      kind: "image",
      url: asString(obj.url, `${path}.url`),
      base: asString(obj.base, `${path}.base`),
      overlayOpacity: opacity,
    };
  }
  failConfig(`${path}.kind`, '"tile", "solid", or "image"');
}

function parseSocials(value: unknown, path: string): LandingSocial[] {
  if (!Array.isArray(value)) failConfig(path, "an array");
  return value.map((item, i) => {
    const p = `${path}[${i}]`;
    const obj = asRecord(item, p);
    if (
      typeof obj.platform !== "string" ||
      !PLATFORMS.has(obj.platform as SocialPlatform)
    ) {
      failConfig(`${p}.platform`, `one of ${[...PLATFORMS].join(", ")}`);
    }
    return {
      platform: obj.platform as SocialPlatform,
      label: asLocalized(obj.label, `${p}.label`),
      handle: asOptionalString(obj.handle, `${p}.handle`),
      url: asString(obj.url, `${p}.url`),
    };
  });
}

function parseLocations(value: unknown, path: string): LandingLocation[] {
  if (!Array.isArray(value)) failConfig(path, "an array");
  return value.map((item, i) => {
    const p = `${path}[${i}]`;
    const obj = asRecord(item, p);
    return {
      title: asLocalized(obj.title, `${p}.title`),
      hint:
        obj.hint === undefined ? undefined : asLocalized(obj.hint, `${p}.hint`),
      mapsUrl: asString(obj.mapsUrl, `${p}.mapsUrl`),
    };
  });
}

export function parseLandingConfig(raw: unknown): LandingConfig {
  const obj = asRecord(raw, "landing");
  const logo = asRecord(obj.logo, "landing.logo");
  const headingsObj =
    obj.headings === undefined
      ? undefined
      : asRecord(obj.headings, "landing.headings");

  return {
    name: asString(obj.name, "landing.name"),
    logo: {
      src: asString(logo.src, "landing.logo.src"),
      width: asPositiveNumber(logo.width, "landing.logo.width"),
      height: asPositiveNumber(logo.height, "landing.logo.height"),
    },
    tagline: parseStory(obj.tagline, "landing.tagline"),
    footerStory: parseStory(obj.footerStory, "landing.footerStory"),
    background: parseBackground(obj.background, "landing.background"),
    showMenuCard: asOptionalBoolean(
      obj.showMenuCard,
      true,
      "landing.showMenuCard"
    ),
    showReviewCard: asOptionalBoolean(
      obj.showReviewCard,
      true,
      "landing.showReviewCard"
    ),
    headings: headingsObj
      ? {
          social:
            headingsObj.social === undefined
              ? undefined
              : asLocalized(headingsObj.social, "landing.headings.social"),
          location:
            headingsObj.location === undefined
              ? undefined
              : asLocalized(headingsObj.location, "landing.headings.location"),
        }
      : undefined,
    socials: parseSocials(obj.socials, "landing.socials"),
    locations: parseLocations(obj.locations, "landing.locations"),
  };
}
