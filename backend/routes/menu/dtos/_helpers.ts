import { z } from "zod";

export const PG_INT_MAX = 2_147_483_647;

export const hasNoNullBytes = (value: string): boolean => !value.includes("\0");

export const hasUniqueIds = (ids: readonly number[]): boolean =>
  new Set(ids).size === ids.length;

export const positiveInt = (max: number = PG_INT_MAX) =>
  z.number().refine((n) => Number.isInteger(n) && n >= 1 && n <= max);

export const nonNegativeInt = (max: number = PG_INT_MAX) =>
  z.number().refine((n) => Number.isInteger(n) && n >= 0 && n <= max);

export const numericParam = (max: number = PG_INT_MAX) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(positiveInt(max));

export const safeString = (limits: { min?: number; max: number }) => {
  let schema = z.string().trim();
  if (limits.min !== undefined) {
    schema = schema.min(limits.min);
  }
  return schema.max(limits.max).refine(hasNoNullBytes);
};

export const nullableSafeString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(hasNoNullBytes)
    .transform((value) => (value === "" ? null : value))
    .nullable();

export const uniquePositiveIds = (max: number = PG_INT_MAX) =>
  z.array(positiveInt(max)).refine(hasUniqueIds);
