import { sql, type AnyColumn, type SQL } from "drizzle-orm";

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
