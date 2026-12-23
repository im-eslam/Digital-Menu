import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { menuAddons } from "./addons.ts";
import { menuProducts } from "./products.ts";

export const menuProductAddons = pgTable(
  "menu_product_addons",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    productId: integer("product_id")
      .notNull()
      .references(() => menuProducts.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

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
    uniqueIndex("ix_menu_product_addons_pair").on(t.productId, t.addonId),

    index("ix_menu_product_addons_product").on(t.productId, t.sortOrder, t.id),

    index("ix_menu_product_addons_addon").on(t.addonId),
    
    check("ck_menu_product_addons_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuProductAddon = typeof menuProductAddons.$inferSelect;
