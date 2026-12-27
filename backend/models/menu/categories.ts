import { sql } from "drizzle-orm";
import {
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

export const MENU_CATEGORY_LIMITS = {
  name: { min: 1, max: 120 },
} as const;

export const menuCategories = pgTable(
  "menu_categories",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    configId: varchar("config_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    nameEn: varchar("name_en", {
      length: MENU_CATEGORY_LIMITS.name.max,
    }).notNull(),
    nameAr: varchar("name_ar", {
      length: MENU_CATEGORY_LIMITS.name.max,
    }).notNull(),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    check(
      "ck_menu_categories_name_min_length",
      sql`length(trim(${t.nameEn})) >= ${sql.raw(String(MENU_CATEGORY_LIMITS.name.min))} AND length(trim(${t.nameAr})) >= ${sql.raw(String(MENU_CATEGORY_LIMITS.name.min))}`
    ),
    check("ck_menu_categories_sort_order", sql`${t.sortOrder} >= 0`),

    unique("uq_menu_categories_config_id").on(t.configId, t.id),

    uniqueIndex("ix_menu_categories_name_en").on(
      t.configId,
      sql`lower(trim(${t.nameEn}))`
    ),
    
    uniqueIndex("ix_menu_categories_name_ar").on(
      t.configId,
      sql`lower(trim(${t.nameAr}))`
    ),

    index("ix_menu_categories_config").on(t.configId, t.sortOrder, t.id),
  ]
);

export type MenuCategory = typeof menuCategories.$inferSelect;
