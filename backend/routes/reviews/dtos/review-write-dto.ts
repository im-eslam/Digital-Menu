import { z } from "zod";
import { REVIEW_LIMITS } from "../../../models/reviews.ts";

const PG_INT_MAX = 2_147_483_647;

const hasNoNullBytes = (value: string): boolean => !value.includes("\0");

const positiveInt = (max: number) =>
  z.number().refine((n) => Number.isInteger(n) && n >= 1 && n <= max);

const numericParam = (max: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(positiveInt(max));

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

export const createReviewInputSchema = z
  .object({
    message: reviewMessageSchema,
    name: reviewNameSchema.optional().default(""),
    contact: reviewContactSchema.optional().default(""),
    website: z.string().trim().optional().default(""),
  })
  .strict();

export const reviewIdParamSchema = z.object({ id: numericParam(PG_INT_MAX) });

export const listReviewsQuerySchema = z.object({
  q: reviewSearchSchema
    .optional()
    .transform((value) => (value ? value : undefined)),
  page: numericParam(REVIEW_LIMITS.paging.maxPage).optional().default(1),
  perPage: numericParam(REVIEW_LIMITS.paging.maxPerPage)
    .optional()
    .default(REVIEW_LIMITS.paging.defaultPerPage),
});

export const deleteReviewsInputSchema = z
  .object({
    ids: z
      .array(positiveInt(PG_INT_MAX))
      .min(1)
      .max(REVIEW_LIMITS.bulkDelete.maxIds)
      .transform((ids) => [...new Set(ids)]),
  })
  .strict();

export type CreateReviewInput = Omit<
  z.infer<typeof createReviewInputSchema>,
  "website"
>;
export type ReviewIdParam = z.infer<typeof reviewIdParamSchema>;
export type ListReviewsQuery = z.infer<typeof listReviewsQuerySchema>;
export type DeleteReviewsInput = z.infer<typeof deleteReviewsInputSchema>;
