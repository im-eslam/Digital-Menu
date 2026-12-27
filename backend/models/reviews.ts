import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS, clients } from "./clients/clients.ts";

export const REVIEW_LIMITS = {
  message: { min: 3, max: 1000 },
  name: { max: 80 },
  contact: { max: 120 },
} as const;

export const reviews = pgTable(
  "reviews",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientId: varchar("client_id", {
      length: CLIENT_LIMITS.id.max,
    })
      .notNull()
      .references(() => clients.id, {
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

    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "ck_reviews_message_min_length",
      sql`length(trim(${t.message})) >= ${sql.raw(String(REVIEW_LIMITS.message.min))}`
    ),

    index("ix_reviews_client_created").on(
      t.clientId,
      t.createdAt.desc(),
      t.id.desc()
    ),
  ]
);

export type Review = typeof reviews.$inferSelect;
