import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const CLIENT_LIMITS = {
  id: { min: 1, max: 50, pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/ },
  path: { min: 1, max: 50, pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/ },
  name: { min: 1, max: 120 },
} as const;

export const clients = pgTable(
  "clients",
  {
    id: varchar("id", { length: CLIENT_LIMITS.id.max }).primaryKey(),

    path: varchar("path", { length: CLIENT_LIMITS.path.max }).notNull(),

    name: varchar("name", { length: CLIENT_LIMITS.name.max }).notNull(),

    isActive: boolean("is_active").notNull().default(true),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "ck_clients_id_pattern",
      sql`${t.id} ~ '${sql.raw(CLIENT_LIMITS.id.pattern.source)}'`
    ),

    check(
      "ck_clients_path_pattern",
      sql`${t.path} ~ '${sql.raw(CLIENT_LIMITS.path.pattern.source)}'`
    ),
    
    check(
      "ck_clients_name_min_length",
      sql`length(trim(${t.name})) >= ${sql.raw(String(CLIENT_LIMITS.name.min))}`
    ),

    uniqueIndex("ix_clients_path").on(t.path),
  ]
);

export type Client = typeof clients.$inferSelect;
