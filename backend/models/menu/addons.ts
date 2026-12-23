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

export const menuAddons = pgTable(
  "menu_addons",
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

    price: integer("price").notNull(),
  },
  (t) => [
    index("ix_menu_addons_client").on(t.clientId, t.id),
    unique("uq_menu_addons_client_id").on(t.clientId, t.id),
    check("ck_menu_addons_price", sql`${t.price} >= 0`),
  ]
);

export type MenuAddon = typeof menuAddons.$inferSelect;
