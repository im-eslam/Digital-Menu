import { z } from "zod";
import { REVIEW_LIMITS } from "../../../schema/_index.ts";

const hasNoNullBytes = (value: string): boolean => !value.includes("\0");

const numericParam = (max: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(max));

export const reviewMessageSchema = z
  .string()
  .trim()
  .min(REVIEW_LIMITS.message.min)
  .max(REVIEW_LIMITS.message.max)
  .refine(hasNoNullBytes);

export const reviewNameSchema = z
  .string()
  .trim()
  .max(REVIEW_LIMITS.name.max)
  .refine(hasNoNullBytes);

export const reviewContactSchema = z
  .string()
  .trim()
  .max(REVIEW_LIMITS.contact.max)
  .refine(hasNoNullBytes);

export const reviewSearchSchema = z
  .string()
  .trim()
  .max(REVIEW_LIMITS.search.max)
  .refine(hasNoNullBytes);

export const reviewPageSchema = numericParam(REVIEW_LIMITS.paging.maxPage);

export const reviewPerPageSchema = numericParam(
  REVIEW_LIMITS.paging.maxPerPage
);

export const createReviewInputSchema = z.object({
  message: reviewMessageSchema,
  name: reviewNameSchema.optional().default(""),
  contact: reviewContactSchema.optional().default(""),
  website: z.string().trim().optional().default(""),
});

export const listReviewsQuerySchema = z.object({
  q: reviewSearchSchema
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  page: reviewPageSchema.optional().default(1),
  perPage: reviewPerPageSchema
    .optional()
    .default(REVIEW_LIMITS.paging.defaultPerPage),
});

export const deleteReviewsInputSchema = z.object({
  ids: z
    .array(z.number().int().min(1).max(2_147_483_647))
    .min(1)
    .max(REVIEW_LIMITS.bulkDelete.maxIds)
    .transform((ids) => [...new Set(ids)]),
});

export type CreateReviewBody = z.infer<typeof createReviewInputSchema>;
export type CreateReviewInput = Omit<CreateReviewBody, "website">;
export type ListReviewsQuery = z.infer<typeof listReviewsQuerySchema>;
export type DeleteReviewsInput = z.infer<typeof deleteReviewsInputSchema>;
