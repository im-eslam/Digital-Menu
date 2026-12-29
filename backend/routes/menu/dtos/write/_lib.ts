import { z } from "zod";

export const PG_INT_MAX = 2_147_483_647;
export const MAX_BULK_ITEMS = 100;
export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
] as const;

export const IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
};

export const hasNoNullBytes = (value: string): boolean => !value.includes("\0");

export const hasUniqueIds = (ids: readonly number[]): boolean =>
  new Set(ids).size === ids.length;

export const positiveInt = (max: number = PG_INT_MAX) =>
  z.number().refine((n) => Number.isInteger(n) && n >= 1 && n <= max);

export const nonNegativeInt = (max: number = PG_INT_MAX) =>
  z.number().refine((n) => Number.isInteger(n) && n >= 0 && n <= max);

export const numericParam = (max: number = PG_INT_MAX) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(positiveInt(max));

export const safeString = (limits: { min?: number; max: number }) => {
  let schema = z.string().trim();
  if (limits.min !== undefined) {
    schema = schema.min(limits.min);
  }
  return schema.max(limits.max).refine(hasNoNullBytes);
};

export const nullableSafeString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(hasNoNullBytes)
    .transform((value) => (value === "" ? null : value))
    .nullable();

export const uniquePositiveIds = (max: number = PG_INT_MAX) =>
  z.array(positiveInt(max)).refine(hasUniqueIds);

export const idParamSchema = z.object({
  id: numericParam(),
});

export const deleteIdsInputSchema = z
  .object({
    ids: z
      .array(positiveInt())
      .min(1)
      .max(MAX_BULK_ITEMS)
      .transform((ids) => [...new Set(ids)]),
  })
  .strict();

export const imageUploadInputSchema = z.object({
  file: z
    .unknown()
    .superRefine((value, ctx) => {
      if (!(value instanceof File)) {
        ctx.addIssue({
          code: "invalid_type",
          expected: "custom",
          input: value,
        });
        return;
      }

      if (value.size === 0) {
        ctx.addIssue({
          code: "too_small",
          minimum: 1,
          origin: "file",
          inclusive: true,
          input: value,
        });
        return;
      }

      if (value.size > MAX_IMAGE_UPLOAD_BYTES) {
        ctx.addIssue({
          code: "too_big",
          maximum: MAX_IMAGE_UPLOAD_BYTES,
          origin: "file",
          inclusive: true,
          input: value,
        });
        return;
      }

      const allowed: readonly string[] = ALLOWED_IMAGE_MIME_TYPES;
      if (!allowed.includes(value.type.toLowerCase())) {
        ctx.addIssue({
          code: "custom",
          input: value,
        });
      }
    })
    .transform((value) => value as File),
});

export type IdParam = z.infer<typeof idParamSchema>;
export type DeleteIdsInput = z.infer<typeof deleteIdsInputSchema>;
export type ImageUploadInput = z.infer<typeof imageUploadInputSchema>;
