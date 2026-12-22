import {
  index,
  integer,
  pgTable,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS, clients } from "./clients.ts";

export const REVIEW_LIMITS = {
  message: { min: 3, max: 1000 },
  name: { max: 80 },
  contact: { max: 120 },
  search: { max: 120 },
  bulkDelete: { maxIds: 100 },
  paging: { defaultPerPage: 20, maxPerPage: 100, maxPage: 10_000 },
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
    index("ix_reviews_client_created").on(
      t.clientId,
      t.createdAt.desc(),
      t.id.desc()
    ),
  ]
);

export type Review = typeof reviews.$inferSelect;
