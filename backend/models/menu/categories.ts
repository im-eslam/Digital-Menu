import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients.ts";
import { menuConfig } from "./config.ts";
import { MENU_LIMITS } from "./constants.ts";

export const menuCategories = pgTable(
  "menu_categories",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientId: varchar("client_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    nameEn: varchar("name_en", { length: MENU_LIMITS.name.max }).notNull(),
    nameAr: varchar("name_ar", { length: MENU_LIMITS.name.max }).notNull(),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("ix_menu_categories_client").on(t.clientId, t.sortOrder, t.id),
    unique("uq_menu_categories_client_id").on(t.clientId, t.id),
    check("ck_menu_categories_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuCategory = typeof menuCategories.$inferSelect;
