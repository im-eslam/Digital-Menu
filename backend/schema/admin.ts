import { sql } from "drizzle-orm";
import {
  check,
  integer,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS, clients } from "./clients.ts";

export const LANGUAGES = ["en", "ar"] as const;

export const ADMIN_ROLE = {
  MASTER: 0,
  CLIENT_ADMIN: 1,
} as const;
export type AdminRole = (typeof ADMIN_ROLE)[keyof typeof ADMIN_ROLE];

export const ADMIN_LIMITS = {
  username: { min: 3, max: 50, pattern: /^[a-zA-Z0-9._-]{3,50}$/ },
  password: { min: 10, max: 128 },
  language: { max: 2 },
  passwordHash: { max: 255 },
} as const;

export const adminUsers = pgTable(
  "admin_users",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientId: varchar("client_id", {
      length: CLIENT_LIMITS.id.max,
    }).references(() => clients.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),

    username: varchar("username", {
      length: ADMIN_LIMITS.username.max,
    }).notNull(),

    passwordHash: varchar("password_hash", {
      length: ADMIN_LIMITS.passwordHash.max,
    }).notNull(),

    language: varchar("language", { length: ADMIN_LIMITS.language.max })
      .notNull()
      .default(LANGUAGES[0]),

    roleLevel: integer("role_level")
      .$type<AdminRole>()
      .notNull()
      .default(ADMIN_ROLE.CLIENT_ADMIN),

    deletedAt: timestamp("deleted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ix_admin_users_username_active")
      .on(t.clientId, t.username)
      .where(sql`${t.deletedAt} IS NULL AND ${t.clientId} IS NOT NULL`),

    uniqueIndex("ix_admin_users_single_master_active")
      .on(sql`(1)`)
      .where(sql`${t.deletedAt} IS NULL AND ${t.clientId} IS NULL`),

    check(
      "ck_admin_users_language",
      sql`${t.language} IN (${sql.join(
        LANGUAGES.map((lang) => sql.raw(`'${lang}'`)),
        sql`, `
      )})`
    ),

    check(
      "ck_admin_users_role_client",
      sql`(${t.roleLevel} = ${sql.raw(String(ADMIN_ROLE.MASTER))} AND ${t.clientId} IS NULL) OR (${t.roleLevel} = ${sql.raw(String(ADMIN_ROLE.CLIENT_ADMIN))} AND ${t.clientId} IS NOT NULL)`
    ),
  ]
);
