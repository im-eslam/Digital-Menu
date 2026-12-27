import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients.ts";
import { menuConfig } from "./config.ts";

export const MENU_PAIRING_LIMITS = {
  name: { min: 1, max: 120 },
} as const;

export const menuPairings = pgTable(
  "menu_pairings",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    configId: varchar("config_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    nameEn: varchar("name_en", {
      length: MENU_PAIRING_LIMITS.name.max,
    }).notNull(),
    nameAr: varchar("name_ar", {
      length: MENU_PAIRING_LIMITS.name.max,
    }).notNull(),

    price: integer("price").notNull(),
    discount: integer("discount").notNull().default(0),
    final: integer("final")
      .notNull()
      .generatedAlwaysAs(sql`price - discount`),

    isAvailable: boolean("is_available").notNull().default(true),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    check(
      "ck_menu_pairings_name_min_length",
      sql`length(trim(${t.nameEn})) >= ${sql.raw(String(MENU_PAIRING_LIMITS.name.min))} AND length(trim(${t.nameAr})) >= ${sql.raw(String(MENU_PAIRING_LIMITS.name.min))}`
    ),

    check("ck_menu_pairings_price", sql`${t.price} >= 0`),

    check(
      "ck_menu_pairings_discount",
      sql`${t.discount} >= 0 AND ${t.discount} <= ${t.price}`
    ),

    check("ck_menu_pairings_sort_order", sql`${t.sortOrder} >= 0`),

    unique("uq_menu_pairings_config_id").on(t.configId, t.id),

    index("ix_menu_pairings_config").on(t.configId, t.sortOrder, t.id),
  ]
);

export type MenuPairing = typeof menuPairings.$inferSelect;
