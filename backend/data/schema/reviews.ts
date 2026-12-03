import { sql } from "drizzle-orm";
import {
  index,
  integer,
  pgTable,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS, clients } from "./clients.ts";

export const REVIEW_LIMITS = {
  id: { max: 2_147_483_647 },
  message: { min: 3, max: 1000 },
  name: { max: 80 },
  contact: { max: 120 },
  website: { max: 200 },
  search: { max: 120 },
  payload: { maxBytes: 16 * 1024 },
  paging: { defaultPerPage: 20, maxPerPage: 100, maxPage: 10_000 },
} as const;

export const reviews = pgTable(
  "reviews",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientSlug: varchar("client_slug", { length: CLIENT_LIMITS.slug.max })
      .notNull()
      .references(() => clients.slug, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    name: varchar("name", { length: REVIEW_LIMITS.name.max })
      .notNull()
      .default(""),
    contact: varchar("contact", { length: REVIEW_LIMITS.contact.max })
      .notNull()
      .default(""),
    message: varchar("message", {
      length: REVIEW_LIMITS.message.max,
    }).notNull(),

    deletedAt: timestamp("deleted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("ix_reviews_created_active")
      .on(t.clientSlug, t.createdAt.desc(), t.id.desc())
      .where(sql`${t.deletedAt} IS NULL`),
  ]
);
