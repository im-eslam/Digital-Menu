import { z } from "zod";
import { REVIEW_LIMITS } from "../../../data/schema.ts";

function isValidText(value: string): boolean {
  if (value.includes("\0")) return false;
  return Buffer.from(value, "utf8").toString("utf8") === value;
}

const positiveIntString = (max: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(max));

export const reviewIdSchema = positiveIntString(REVIEW_LIMITS.id.max);

export const reviewPageSchema = positiveIntString(REVIEW_LIMITS.paging.maxPage);

export const reviewPerPageSchema = positiveIntString(
  REVIEW_LIMITS.paging.maxPerPage
);

export const createReviewInputSchema = z.object({
  message: z
    .string()
    .trim()
    .min(REVIEW_LIMITS.message.min)
    .max(REVIEW_LIMITS.message.max)
    .refine(isValidText),
  name: z
    .string()
    .trim()
    .max(REVIEW_LIMITS.name.max)
    .refine(isValidText)
    .optional()
    .default(""),
  contact: z
    .string()
    .trim()
    .max(REVIEW_LIMITS.contact.max)
    .refine(isValidText)
    .optional()
    .default(""),
  website: z
    .string()
    .optional()
    .default("")
    .transform((value) => value.trim().slice(0, REVIEW_LIMITS.website.max)),
});

export const listReviewsQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(REVIEW_LIMITS.search.max)
    .refine(isValidText)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  page: reviewPageSchema.optional().default(1),
  perPage: reviewPerPageSchema
    .optional()
    .default(REVIEW_LIMITS.paging.defaultPerPage),
});

export type CreateReviewInput = z.infer<typeof createReviewInputSchema>;
export type ListReviewsQuery = z.infer<typeof listReviewsQuerySchema>;
