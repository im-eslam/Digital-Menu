import type { z } from "zod";
import { Result, type AppError } from "./returns.ts";

export type FieldErrorMap = Record<string, Record<string, AppError>>;

export function parseInput<T>(
  schema: z.ZodType<T>,
  value: unknown,
  fieldErrorMap: FieldErrorMap,
  fallback: AppError
): Result<T> {
  const parsed = schema.safeParse(value);
  if (parsed.success) {
    return Result.ok(parsed.data);
  }

  const firstIssue = parsed.error.issues[0];
  const field = String(firstIssue.path[0] ?? "");
  const mapped = fieldErrorMap[field]?.[firstIssue.code];

  return Result.fail(mapped ?? fallback, parsed.error);
}
