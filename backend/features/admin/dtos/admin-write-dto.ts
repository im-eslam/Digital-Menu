import { z } from "zod";
import { ADMIN_LIMITS, LANGUAGES } from "../../../schema/_index.ts";

export const adminUsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(ADMIN_LIMITS.username.min)
  .max(ADMIN_LIMITS.username.max)
  .regex(ADMIN_LIMITS.username.pattern);

export const adminPasswordSchema = z
  .string()
  .min(ADMIN_LIMITS.password.min)
  .max(ADMIN_LIMITS.password.max);

export const loginInputSchema = z.object({
  username: adminUsernameSchema,
  password: z.string().min(1).max(ADMIN_LIMITS.password.max),
});

export const updateAdminInputSchema = z
  .object({
    username: adminUsernameSchema.optional(),
    newPassword: adminPasswordSchema.optional(),
    language: z.enum(LANGUAGES).optional(),
    currentPassword: z
      .string()
      .min(1)
      .max(ADMIN_LIMITS.password.max)
      .optional(),
  })
  .refine(
    (input) =>
      input.username !== undefined ||
      input.newPassword !== undefined ||
      input.language !== undefined
  )
  .refine(
    (input) =>
      input.newPassword === undefined || input.currentPassword !== undefined,
    { path: ["currentPassword"] }
  );

export type LoginInput = z.infer<typeof loginInputSchema>;
export type UpdateAdminInput = z.infer<typeof updateAdminInputSchema>;
