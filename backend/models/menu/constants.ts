import { sql } from "drizzle-orm";
import { check, type AnyPgColumn } from "drizzle-orm/pg-core";

export const AVAILABILITY = ["in_stock", "out_of_stock"] as const;
export const BADGES = ["new", "top"] as const;

export type Availability = (typeof AVAILABILITY)[number];
export type Badge = (typeof BADGES)[number];

export const MENU_LIMITS = {
  name: { min: 1, max: 120 },
  description: { max: 2000 },
  image: { max: 500 },
  currency: { min: 1, max: 10 },
  priceOptionName: { max: 60 },
  availability: { max: 20 },
  badge: { max: 20 },
} as const;

/** Builds a SQL `IN (...)` CHECK constraint from a fixed string tuple. */
export function enumCheck(
  constraintName: string,
  column: AnyPgColumn,
  values: readonly string[]
) {
  return check(
    constraintName,
    sql`${column} IN (${sql.raw(values.map((v) => `'${v}'`).join(", "))})`
  );
}
