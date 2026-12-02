// import { z } from "zod";
// import { ADMIN_LIMITS } from "../../data/schema.ts";

// export const LANGUAGES = ["en", "ar"] as const;

// const usernameField = z
//   .string()
//   .trim()
//   .toLowerCase()
//   .min(ADMIN_LIMITS.username.min)
//   .max(ADMIN_LIMITS.username.max)
//   .regex(ADMIN_LIMITS.username.pattern);

// const passwordField = z
//   .string()
//   .min(ADMIN_LIMITS.password.min)
//   .max(ADMIN_LIMITS.password.max);

// export const loginInputSchema = z.object({
//   username: z
//     .string()
//     .trim()
//     .toLowerCase()
//     .min(1)
//     .max(ADMIN_LIMITS.username.max),
//   password: z.string().min(1).max(ADMIN_LIMITS.password.max),
// });

// export const updateAdminInputSchema = z
//   .object({
//     currentPassword: z.string().min(1).optional(),
//     username: usernameField.optional(),
//     newPassword: passwordField.optional(),
//     language: z.enum(LANGUAGES).optional(),
//   })
//   .refine((input) => Object.keys(input).length > 0, {
//     message: "Nothing to update",
//   });

// export type LoginInput = z.infer<typeof loginInputSchema>;
// export type UpdateAdminInput = z.infer<typeof updateAdminInputSchema>;

// // ---- Outputs: response bodies ----

// export interface AdminProfile {
//   id: number;
//   username: string;
//   language: (typeof LANGUAGES)[number];
// }

// export interface LoginOutput {
//   token: string;
// }
