import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients.ts";
import { menuAddons } from "./addons.ts";
import { menuProducts } from "./products.ts";

export const menuProductAddons = pgTable(
  "menu_product_addons",
  {
    clientId: varchar("client_id", { length: CLIENT_LIMITS.id.max }).notNull(),
    productId: integer("product_id").notNull(),

    addonId: integer("addon_id")
      .notNull()
      .references(() => menuAddons.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    isBaristaWay: boolean("is_barista_way").notNull().default(false),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.addonId] }),
    foreignKey({
      name: "menu_product_addons_client_product_fk",
      columns: [t.clientId, t.productId],
      foreignColumns: [menuProducts.clientId, menuProducts.id],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    index("ix_menu_product_addons_client").on(
      t.clientId,
      t.productId,
      t.sortOrder,
      t.addonId
    ),
    check("ck_menu_product_addons_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuProductAddon = typeof menuProductAddons.$inferSelect;
