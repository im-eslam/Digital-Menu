import { eq, isNull, sql, type AnyColumn, type SQL } from "drizzle-orm";

export function hasDefinedValues(patch: Record<string, unknown>): boolean {
  return Object.values(patch).some((value) => value !== undefined);
}

export function eqOrNull<T>(column: AnyColumn, value: T | null): SQL {
  return value === null ? isNull(column) : eq(column, value);
}

export function buildNextSortOrder(column: AnyColumn): SQL<number> {
  return sql<number>`coalesce(max(${column}) + 1, 0)`.mapWith(Number);
}

export function buildSortOrderCase(
  column: AnyColumn,
  orderedIds: readonly number[]
): SQL {
  const branches = sql.join(
    orderedIds.map(
      (id, index) => sql`WHEN ${id}::integer THEN ${index}::integer`
    ),
    sql` `
  );
  return sql`CASE ${column} ${branches} END`;
}
