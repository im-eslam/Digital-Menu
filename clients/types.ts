import {
  isSocialPlatform,
  type LandingConfig,
  type LandingSocial,
} from "@/features/landing/interface";
import type { ReviewConfig } from "@/features/review/interface";
import type { ThemeConfig } from "@/lib/theme";

export interface ClientConfig {
  readonly theme: ThemeConfig;
  readonly landing: LandingConfig;
  readonly review: ReviewConfig;
}

type RawLandingConfig = Omit<LandingConfig, "socials"> & {
  socials: Array<Omit<LandingSocial, "platform"> & { platform: string }>;
};

export function createClientConfig(parts: {
  theme: ThemeConfig;
  landing: RawLandingConfig;
  review: ReviewConfig;
}): ClientConfig {
  const socials: LandingSocial[] = parts.landing.socials.map((social) => {
    if (!isSocialPlatform(social.platform)) {
      throw new Error(
        `Invalid social platform "${social.platform}" in client config.`
      );
    }
    return { ...social, platform: social.platform };
  });

  return {
    theme: parts.theme,
    landing: { ...parts.landing, socials },
    review: parts.review,
  };
}
