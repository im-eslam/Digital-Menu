import { z } from "zod";
import { REVIEW_LIMITS } from "../../../models/reviews.ts";

const PG_INT_MAX = 2_147_483_647;
const MAX_SEARCH = 120;
const MAX_DELETE_IDS = 100;
const DEFAULT_PER_PAGE = 20;
const MAX_PER_PAGE = 100;
const MAX_PAGE = 10_000;

const noNullBytes = (value: string) => !value.includes("\0");

const positiveInt = (max: number) =>
  z.number().refine((n) => Number.isInteger(n) && n >= 1 && n <= max);

const numericParam = (max: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(positiveInt(max));

export const createReviewInputSchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(REVIEW_LIMITS.message.min)
      .max(REVIEW_LIMITS.message.max)
      .refine(noNullBytes),
    name: z
      .string()
      .trim()
      .max(REVIEW_LIMITS.name.max)
      .refine(noNullBytes)
      .optional()
      .default(""),
    contact: z
      .string()
      .trim()
      .max(REVIEW_LIMITS.contact.max)
      .refine(noNullBytes)
      .optional()
      .default(""),
    website: z.string().trim().optional().default(""),
  })
  .strict();

export const reviewIdParamSchema = z.object({ id: numericParam(PG_INT_MAX) });

export const listReviewsQuerySchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(MAX_SEARCH)
      .refine(noNullBytes)
      .optional()
      .transform((value) => (value ? value : undefined)),
    from: z.iso
      .date()
      .transform((d) => new Date(`${d}T00:00:00.000Z`))
      .optional(),
    to: z.iso
      .date()
      .transform((d) => new Date(`${d}T23:59:59.999Z`))
      .optional(),
    page: numericParam(MAX_PAGE).optional().default(1),
    perPage: numericParam(MAX_PER_PAGE).optional().default(DEFAULT_PER_PAGE),
  })
  .strict()
  .refine((q) => !q.from || !q.to || q.from <= q.to);

export const deleteReviewsInputSchema = z
  .object({
    ids: z
      .array(positiveInt(PG_INT_MAX))
      .min(1)
      .max(MAX_DELETE_IDS)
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
