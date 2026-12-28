import { z } from "zod";
import { isPasswordTruncated } from "../../../lib/password.ts";
import { USER_LIMITS } from "../../../models/users.ts";

export const loginInputSchema = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .min(1)
      .max(USER_LIMITS.username.max)
      .refine((value) => !value.includes("\0")),
    password: z
      .string()
      .min(1)
      .max(USER_LIMITS.password.max)
      .refine((value) => !isPasswordTruncated(value)),
  })
  .strict();

export type LoginInput = z.infer<typeof loginInputSchema>;
