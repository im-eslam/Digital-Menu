import { z } from "zod";
import { numericParam, positiveInt } from "./_helpers.ts";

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
  file: z.instanceof(File).superRefine((file, ctx) => {
    if (file.size === 0) {
      ctx.addIssue({
        code: "too_small",
        minimum: 1,
        origin: "file",
        inclusive: true,
        input: file,
      });
      return;
    }

    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      ctx.addIssue({
        code: "too_big",
        maximum: MAX_IMAGE_UPLOAD_BYTES,
        origin: "file",
        inclusive: true,
        input: file,
      });
      return;
    }

    const allowed: readonly string[] = ALLOWED_IMAGE_MIME_TYPES;
    if (!allowed.includes(file.type.toLowerCase())) {
      ctx.addIssue({
        code: "custom",
        input: file,
      });
    }
  }),
});

export type IdParam = z.infer<typeof idParamSchema>;
export type DeleteIdsInput = z.infer<typeof deleteIdsInputSchema>;
export type ImageUploadInput = z.infer<typeof imageUploadInputSchema>;
