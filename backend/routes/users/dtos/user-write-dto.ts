import { z } from "zod";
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
  .max(USER_LIMITS.password.max);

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
    .pipe(
      z.number().refine((n) => Number.isInteger(n) && n >= 1 && n <= PG_INT_MAX)
    ),
});

export const createUserInputSchema = z.object({
  username: userUsernameSchema,
  password: userPasswordSchema,
  language: userLanguageSchema.optional().default(LANGUAGES[0]),
  permissions: userPermissionsSchema,
});

const rejectPermissionsOnProfile = (value: unknown): boolean =>
  typeof value !== "object" ||
  value === null ||
  !("permissions" in value) ||
  (value as { permissions?: unknown }).permissions === undefined;

export const updateProfileInputSchema = z
  .unknown()
  .refine(rejectPermissionsOnProfile)
  .pipe(
    z
      .object({
        username: userUsernameSchema.optional(),
        password: userPasswordSchema.optional(),
        currentPassword: z
          .string()
          .min(1)
          .max(USER_LIMITS.password.max)
          .optional(),
        language: userLanguageSchema.optional(),
      })
      .refine(
        (input) =>
          input.username !== undefined ||
          input.password !== undefined ||
          input.language !== undefined
      )
  );

export const updateUserInputSchema = z
  .object({
    username: userUsernameSchema.optional(),
    password: userPasswordSchema.optional(),
    currentPassword: z.string().min(1).max(USER_LIMITS.password.max).optional(),
    language: userLanguageSchema.optional(),
    permissions: userPermissionsSchema.optional(),
  })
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
