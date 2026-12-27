import { z } from "zod";
import { CLIENT_INFO_LIMITS } from "../../../models/clients/client-info.ts";

const hasNoNullBytes = (value: string): boolean => !value.includes("\0");

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const clientInfoPhoneSchema = z
  .string()
  .trim()
  .max(CLIENT_INFO_LIMITS.phone.max)
  .refine(hasNoNullBytes)
  .refine(
    (value) => value === "" || CLIENT_INFO_LIMITS.phone.pattern.test(value)
  );

export const clientInfoUrlSchema = z
  .string()
  .trim()
  .max(CLIENT_INFO_LIMITS.url.max)
  .refine(hasNoNullBytes)
  .refine((value) => value === "" || isHttpUrl(value));

export const workingHoursEntrySchema = z
  .object({
    day: z
      .number()
      .int()
      .min(0)
      .max(CLIENT_INFO_LIMITS.workingHours.days - 1),
    open: z
      .string()
      .regex(CLIENT_INFO_LIMITS.workingHours.openPattern)
      .nullable(),
    close: z
      .string()
      .regex(CLIENT_INFO_LIMITS.workingHours.closePattern)
      .nullable(),
  })
  .strict()
  .refine((entry) => (entry.open === null) === (entry.close === null))
  .refine((entry) => entry.open === null || entry.open !== entry.close);

export const clientWorkingHoursSchema = z
  .array(workingHoursEntrySchema)
  .length(CLIENT_INFO_LIMITS.workingHours.days)
  .refine((entries) => {
    const seen = new Set(entries.map((entry) => entry.day));
    return seen.size === CLIENT_INFO_LIMITS.workingHours.days;
  });

export const createClientInfoInputSchema = z
  .object({
    phone: clientInfoPhoneSchema.optional().default(""),
    googleReviewUrl: clientInfoUrlSchema.optional().default(""),
    instagramUrl: clientInfoUrlSchema.optional().default(""),
    tiktokUrl: clientInfoUrlSchema.optional().default(""),
    facebookUrl: clientInfoUrlSchema.optional().default(""),
    xUrl: clientInfoUrlSchema.optional().default(""),
    whatsappUrl: clientInfoUrlSchema.optional().default(""),
    snapchatUrl: clientInfoUrlSchema.optional().default(""),
    youtubeUrl: clientInfoUrlSchema.optional().default(""),
    websiteUrl: clientInfoUrlSchema.optional().default(""),
    workingHours: clientWorkingHoursSchema
      .optional()
      .default(() =>
        Array.from(
          { length: CLIENT_INFO_LIMITS.workingHours.days },
          (_, day) => ({ day, open: null, close: null })
        )
      ),
  })
  .strict();

export const updateClientInfoInputSchema = z
  .object({
    phone: clientInfoPhoneSchema.optional(),
    googleReviewUrl: clientInfoUrlSchema.optional(),
    instagramUrl: clientInfoUrlSchema.optional(),
    tiktokUrl: clientInfoUrlSchema.optional(),
    facebookUrl: clientInfoUrlSchema.optional(),
    xUrl: clientInfoUrlSchema.optional(),
    whatsappUrl: clientInfoUrlSchema.optional(),
    snapchatUrl: clientInfoUrlSchema.optional(),
    youtubeUrl: clientInfoUrlSchema.optional(),
    websiteUrl: clientInfoUrlSchema.optional(),
    workingHours: clientWorkingHoursSchema.optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.phone !== undefined ||
      input.googleReviewUrl !== undefined ||
      input.instagramUrl !== undefined ||
      input.tiktokUrl !== undefined ||
      input.facebookUrl !== undefined ||
      input.xUrl !== undefined ||
      input.whatsappUrl !== undefined ||
      input.snapchatUrl !== undefined ||
      input.youtubeUrl !== undefined ||
      input.websiteUrl !== undefined ||
      input.workingHours !== undefined
  );

export type WorkingHoursEntryInput = z.infer<typeof workingHoursEntrySchema>;
export type ClientWorkingHoursInput = z.infer<typeof clientWorkingHoursSchema>;
export type CreateClientInfoInput = z.infer<typeof createClientInfoInputSchema>;
export type UpdateClientInfoInput = z.infer<typeof updateClientInfoInputSchema>;
