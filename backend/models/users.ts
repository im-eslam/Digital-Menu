import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS, clients } from "./clients.ts";

export const LANGUAGES = ["en", "ar"] as const;
export type Language = (typeof LANGUAGES)[number];

export const USER_PERMISSIONS = {
  reviews: 1 << 0,
  menu: 1 << 1,
  manageUsers: 1 << 2,
} as const;

export const ALL_USER_PERMISSIONS = Object.values(USER_PERMISSIONS).reduce(
  (acc, bit) => acc | bit,
  0
);

export const USER_LIMITS = {
  username: { min: 3, max: 50, pattern: /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,49}$/ },
  password: { min: 10, max: 72 },
  language: { min: 2, max: 2 },
  passwordHash: { min: 1, max: 255 },
} as const;

export const users = pgTable(
  "users",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientId: varchar("client_id", {
      length: CLIENT_LIMITS.id.max,
    }).references(() => clients.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),

    username: varchar("username", {
      length: USER_LIMITS.username.max,
    }).notNull(),

    passwordHash: varchar("password_hash", {
      length: USER_LIMITS.passwordHash.max,
    }).notNull(),

    language: varchar("language", {
      length: USER_LIMITS.language.max,
      enum: LANGUAGES,
    })
      .notNull()
      .default(LANGUAGES[0]),

    isMaster: boolean("is_master").notNull().default(false),
    permissions: integer("permissions").notNull().default(0),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "ck_users_username_pattern",
      sql`${t.username} ~ '${sql.raw(USER_LIMITS.username.pattern.source)}'`
    ),

    check(
      "ck_users_password_hash_min_length",
      sql`length(trim(${t.passwordHash})) >= ${sql.raw(String(USER_LIMITS.passwordHash.min))}`
    ),

    check(
      "ck_users_language",
      sql`${t.language} IN (${sql.raw(LANGUAGES.map((l) => `'${l}'`).join(", "))})`
    ),

    check(
      "ck_users_permissions_shape",
      sql`(${t.isMaster} AND ${t.permissions} = 0) OR (NOT ${t.isMaster} AND ${t.permissions} BETWEEN 0 AND ${sql.raw(String(ALL_USER_PERMISSIONS))})`
    ),

    check(
      "ck_users_master_matches_client",
      sql`${t.isMaster} = (${t.clientId} IS NULL)`
    ),

    uniqueIndex("ix_users_username_per_client")
      .on(t.clientId, t.username)
      .where(sql`${t.clientId} IS NOT NULL`),

    uniqueIndex("ix_users_single_master")
      .on(sql`(1)`)
      .where(sql`${t.isMaster}`),
  ]
);

export type User = typeof users.$inferSelect;
