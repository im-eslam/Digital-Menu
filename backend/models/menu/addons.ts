import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  unique,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients.ts";
import { menuConfig } from "./config.ts";

export const MENU_ADDON_LIMITS = {
  name: { min: 1, max: 120 },
} as const;

export const menuAddons = pgTable(
  "menu_addons",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    configId: varchar("config_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    nameEn: varchar("name_en", {
      length: MENU_ADDON_LIMITS.name.max,
    }).notNull(),
    nameAr: varchar("name_ar", {
      length: MENU_ADDON_LIMITS.name.max,
    }).notNull(),

    price: integer("price").notNull(),

    isAvailable: boolean("is_available").notNull().default(true),
  },
  (t) => [
    check(
      "ck_menu_addons_name_min_length",
      sql`length(trim(${t.nameEn})) >= ${sql.raw(String(MENU_ADDON_LIMITS.name.min))} AND length(trim(${t.nameAr})) >= ${sql.raw(String(MENU_ADDON_LIMITS.name.min))}`
    ),
    check("ck_menu_addons_price", sql`${t.price} >= 0`),

    unique("uq_menu_addons_config_id").on(t.configId, t.id),

    uniqueIndex("ix_menu_addons_name_en").on(
      t.configId,
      sql`lower(trim(${t.nameEn}))`
    ),
    
    uniqueIndex("ix_menu_addons_name_ar").on(
      t.configId,
      sql`lower(trim(${t.nameAr}))`
    ),

    index("ix_menu_addons_config").on(t.configId, t.id),
  ]
);

export type MenuAddon = typeof menuAddons.$inferSelect;
