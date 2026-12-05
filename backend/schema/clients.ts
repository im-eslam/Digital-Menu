import { boolean, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";

export const MASTER_CLIENT_SLUG = "master";

export const CLIENT_LIMITS = {
  slug: {
    min: 2,
    max: 50,
    pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/,
    reserved: [MASTER_CLIENT_SLUG],
  },
  name: { min: 1, max: 120 },
} as const;

export const clients = pgTable("clients", {
  slug: varchar("slug", { length: CLIENT_LIMITS.slug.max }).primaryKey(),

  name: varchar("name", { length: CLIENT_LIMITS.name.max }).notNull(),

  isActive: boolean("is_active").notNull().default(true),

  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
