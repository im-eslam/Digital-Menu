import { z } from "zod";
import { USER_LIMITS } from "../../../models/users.ts";
import { userUsernameSchema } from "../../users/dtos/user-write-dto.ts";

export const loginInputSchema = z.object({
  username: userUsernameSchema,
  password: z.string().min(1).max(USER_LIMITS.password.max),
});

export type LoginInput = z.infer<typeof loginInputSchema>;
