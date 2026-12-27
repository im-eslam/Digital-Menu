import { z } from "zod";
import {
  CLIENT_INFO_LIMITS,
  SOCIAL_PLATFORMS,
} from "../../../models/clients/client-info.ts";

const hasNoNullBytes = (value: string): boolean => !value.includes("\0");

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const safeString = (limits: { min?: number; max: number }) => {
  let schema = z.string().trim();
  if (limits.min !== undefined) {
    schema = schema.min(limits.min);
  }
  return schema.max(limits.max).refine(hasNoNullBytes);
};

const localizedTextSchema = (limits: { min: number; max: number }) =>
  z
    .object({
      en: safeString(limits),
      ar: safeString(limits),
    })
    .strict();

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
  .min(1)
  .max(CLIENT_INFO_LIMITS.url.max)
  .refine(hasNoNullBytes)
  .refine(isHttpUrl);

export const clientInfoGoogleReviewUrlSchema = z
  .string()
  .trim()
  .max(CLIENT_INFO_LIMITS.url.max)
  .refine(hasNoNullBytes)
  .refine((value) => value === "" || isHttpUrl(value));

export const workingHoursShiftSchema = z
  .object({
    open: z.string().regex(CLIENT_INFO_LIMITS.workingHours.openPattern),
    close: z.string().regex(CLIENT_INFO_LIMITS.workingHours.closePattern),
  })
  .strict()
  .refine((shift) => shift.open !== shift.close);

const workingHoursDaySchema = z
  .array(workingHoursShiftSchema)
  .max(CLIENT_INFO_LIMITS.workingHours.maxShiftsPerDay);

export const clientWorkingHoursSchema = z
  .object({
    monday: workingHoursDaySchema,
    tuesday: workingHoursDaySchema,
    wednesday: workingHoursDaySchema,
    thursday: workingHoursDaySchema,
    friday: workingHoursDaySchema,
    saturday: workingHoursDaySchema,
    sunday: workingHoursDaySchema,
  })
  .strict();

export const clientSocialLinkSchema = z
  .object({
    platform: z.enum(SOCIAL_PLATFORMS),
    label: localizedTextSchema(CLIENT_INFO_LIMITS.social.label),
    handle: z
      .string()
      .trim()
      .max(CLIENT_INFO_LIMITS.social.handle.max)
      .refine(hasNoNullBytes)
      .transform((value) => (value === "" ? undefined : value))
      .optional(),
    url: clientInfoUrlSchema,
  })
  .strict();

export const clientSocialsSchema = z
  .array(clientSocialLinkSchema)
  .max(CLIENT_INFO_LIMITS.social.maxItems);

export const clientLocationSchema = z
  .object({
    title: localizedTextSchema(CLIENT_INFO_LIMITS.location.title),
    hint: localizedTextSchema(CLIENT_INFO_LIMITS.location.hint).optional(),
    mapsUrl: clientInfoUrlSchema,
  })
  .strict();

export const clientLocationsSchema = z
  .array(clientLocationSchema)
  .max(CLIENT_INFO_LIMITS.location.maxItems);

export const createClientInfoInputSchema = z
  .object({
    phone: clientInfoPhoneSchema.optional().default(""),
    googleReviewUrl: clientInfoGoogleReviewUrlSchema.optional().default(""),
    workingHours: clientWorkingHoursSchema.optional().default(() => ({
      monday: [],
      tuesday: [],
      wednesday: [],
      thursday: [],
      friday: [],
      saturday: [],
      sunday: [],
    })),
    socials: clientSocialsSchema.optional().default(() => []),
    locations: clientLocationsSchema.optional().default(() => []),
  })
  .strict();

export const updateClientInfoInputSchema = z
  .object({
    phone: clientInfoPhoneSchema.optional(),
    googleReviewUrl: clientInfoGoogleReviewUrlSchema.optional(),
    workingHours: clientWorkingHoursSchema.optional(),
    socials: clientSocialsSchema.optional(),
    locations: clientLocationsSchema.optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.phone !== undefined ||
      input.googleReviewUrl !== undefined ||
      input.workingHours !== undefined ||
      input.socials !== undefined ||
      input.locations !== undefined
  );

export type WorkingHoursShiftInput = z.infer<typeof workingHoursShiftSchema>;
export type ClientWorkingHoursInput = z.infer<typeof clientWorkingHoursSchema>;
export type ClientSocialLinkInput = z.infer<typeof clientSocialLinkSchema>;
export type ClientLocationInput = z.infer<typeof clientLocationSchema>;
export type CreateClientInfoInput = z.infer<typeof createClientInfoInputSchema>;
export type UpdateClientInfoInput = z.infer<typeof updateClientInfoInputSchema>;
