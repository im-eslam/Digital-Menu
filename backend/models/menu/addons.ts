import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, varchar } from "drizzle-orm/pg-core";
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
  },
  (t) => [
    index("ix_menu_addons_config").on(t.configId, t.id),

    check("ck_menu_addons_price", sql`${t.price} >= 0`),
  ]
);

export type MenuAddon = typeof menuAddons.$inferSelect;
