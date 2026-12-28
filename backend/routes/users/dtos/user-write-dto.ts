import { z } from "zod";
import { isPasswordTruncated } from "../../../lib/password.ts";
import {
  ALL_USER_PERMISSIONS,
  LANGUAGES,
  USER_LIMITS,
} from "../../../models/users.ts";

const PG_INT_MAX = 2_147_483_647;

export const userUsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(USER_LIMITS.username.min)
  .max(USER_LIMITS.username.max)
  .regex(USER_LIMITS.username.pattern);

export const userPasswordSchema = z
  .string()
  .min(USER_LIMITS.password.min)
  .max(USER_LIMITS.password.max)
  .refine((value) => !isPasswordTruncated(value));

export const userLanguageSchema = z.enum(LANGUAGES);

export const userPermissionsSchema = z
  .number()
  .int()
  .min(0)
  .max(ALL_USER_PERMISSIONS);

export const userIdParamSchema = z.object({
  id: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(PG_INT_MAX)),
});

export const createUserInputSchema = z
  .object({
    username: userUsernameSchema,
    password: userPasswordSchema,
    language: userLanguageSchema.optional().default(LANGUAGES[0]),
    permissions: userPermissionsSchema,
  })
  .strict();

const baseUpdateUserSchema = z.object({
  username: userUsernameSchema.optional(),
  password: userPasswordSchema.optional(),
  language: userLanguageSchema.optional(),
});

export const updateProfileInputSchema = baseUpdateUserSchema
  .extend({
    currentPassword: z
      .string()
      .min(1)
      .max(USER_LIMITS.password.max)
      .refine((value) => !isPasswordTruncated(value))
      .optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.username !== undefined ||
      input.password !== undefined ||
      input.language !== undefined
  );

export const updateUserInputSchema = baseUpdateUserSchema
  .extend({
    permissions: userPermissionsSchema.optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.username !== undefined ||
      input.password !== undefined ||
      input.language !== undefined ||
      input.permissions !== undefined
  );

export type CreateUserInput = z.infer<typeof createUserInputSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileInputSchema>;
export type UpdateUserInput = z.infer<typeof updateUserInputSchema>;
export type UserIdParam = z.infer<typeof userIdParamSchema>;
