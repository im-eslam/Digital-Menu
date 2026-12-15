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

export const ADMIN_LIMITS = {
  username: { min: 3, max: 50, pattern: /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,49}$/ },
  password: { min: 10, max: 128 },
  language: { max: 2 },
  passwordHash: { max: 255 },
} as const;

export const ADMIN_PERMISSIONS = {
  reviews: 1 << 0,
  menu: 1 << 1,
} as const;

export const ALL_ADMIN_PERMISSIONS = Object.values(ADMIN_PERMISSIONS).reduce(
  (acc, bit) => acc | bit,
  0
);

export const admins = pgTable(
  "admins",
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

    isMaster: boolean("is_master").notNull().default(false),

    permissions: integer("permissions").notNull().default(0),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ix_admins_username_per_client")
      .on(t.clientId, t.username)
      .where(sql`${t.clientId} IS NOT NULL`),

    uniqueIndex("ix_admins_single_master")
      .on(sql`(1)`)
      .where(sql`${t.isMaster}`),

    check(
      "ck_admins_language",
      sql`${t.language} IN (${sql.raw(LANGUAGES.map((l) => `'${l}'`).join(", "))})`
    ),

    check(
      "ck_admins_master_matches_client",
      sql`${t.isMaster} = (${t.clientId} IS NULL)`
    ),

    check(
      "ck_admins_permissions_shape",
      sql`${t.isMaster} OR ${t.permissions} BETWEEN 0 AND ${sql.raw(String(ALL_ADMIN_PERMISSIONS))}`
    ),
  ]
);
