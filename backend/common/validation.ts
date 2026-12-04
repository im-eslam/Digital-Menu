import type { z } from "zod";
import { fail, ok, type Result } from "./results.ts";
import type { AppError } from "./results.ts";

export type FieldErrorMap = Record<string, Record<string, AppError>>;

export class Validation {
  static parse<T>(
    schema: z.ZodType<T>,
    value: unknown,
    fieldErrorMap: FieldErrorMap,
    fallback: AppError
  ): Result<T> {
    const parsed = schema.safeParse(value);
    if (parsed.success) {
      return ok(parsed.data);
    }

    const firstIssue: z.core.$ZodIssue = parsed.error.issues[0];
    const field = String(firstIssue.path[0] ?? "");
    const mapped = fieldErrorMap[field]?.[firstIssue.code];

    return fail(mapped ?? fallback, parsed.error);
  }
}
