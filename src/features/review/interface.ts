import { asOptionalString, asRecord } from "@/lib/validate";

export const REVIEW_LIMITS = {
  message: { min: 3, max: 1000 },
  name: { max: 80 },
  contact: { max: 120 },
} as const;

export interface ReviewConfig {
  googleReviewUrl?: string;
}

export function parseReviewConfig(raw: unknown): ReviewConfig {
  if (raw === undefined) return {};
  const obj = asRecord(raw, "review");
  return {
    googleReviewUrl: asOptionalString(
      obj.googleReviewUrl,
      "review.googleReviewUrl"
    ),
  };
}
