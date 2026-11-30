import { sql } from "drizzle-orm";
import {
  index,
  integer,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const ADMIN_LIMITS = {
  username: { min: 3, max: 50, pattern: /^[a-zA-Z0-9._-]{3,50}$/ },
  password: { min: 10, max: 72 },
} as const;

export const REVIEW_LIMITS = {
  message: { min: 3, max: 1000 },
  name: { max: 80 },
  contact: { max: 120 },
  search: { max: 120 },
  bulkDelete: { maxIds: 100 },
  paging: { defaultPerPage: 20, maxPerPage: 100, maxPage: 100_000 },
} as const;

export const adminUsers = pgTable(
  "admin_users",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    clientId: varchar("client_id", { length: 50 }).notNull(),
    username: varchar("username", { length: 50 }).notNull(),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    language: varchar("language", { length: 5 }).notNull().default("en"),
    deletedAt: timestamp("deleted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ix_admin_users_client_username_active")
      .on(t.clientId, t.username)
      .where(sql`${t.deletedAt} IS NULL`),
  ]
);

export const adminSessions = pgTable("admin_sessions", {
  tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => adminUsers.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const reviews = pgTable(
  "reviews",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    clientId: varchar("client_id", { length: 50 }).notNull(),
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
    index("ix_reviews_client_created_active")
      .on(t.clientId, t.createdAt.desc(), t.id.desc())
      .where(sql`${t.deletedAt} IS NULL`),
  ]
);

export const schema = {
  adminUsers,
  adminSessions,
  reviews,
} as const;
