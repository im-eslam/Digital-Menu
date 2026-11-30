import type { Localized } from "@/lib/i18n";

export const SOCIAL_PLATFORMS = [
  "instagram",
  "tiktok",
  "facebook",
  "x",
  "whatsapp",
  "snapchat",
  "youtube",
  "website",
] as const;

export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export function isSocialPlatform(value: string): value is SocialPlatform {
  return (SOCIAL_PLATFORMS as readonly string[]).includes(value);
}

export interface LandingStory {
  lead: string;
  emphasis: string;
}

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
  tagline: Localized<LandingStory>;
  footerStory: Localized<LandingStory>;
  showMenuCard: boolean;
  showReviewCard: boolean;
  headings?: {
    social?: Localized<string>;
    location?: Localized<string>;
  };
  socials: LandingSocial[];
  locations: LandingLocation[];
}
