import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients/clients.ts";
import { menuAddons } from "./addons.ts";
import { menuConfig } from "./config.ts";
import { menuProducts } from "./products.ts";

export const menuProductAddons = pgTable(
  "menu_product_addons",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    configId: varchar("config_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    productId: integer("product_id").notNull(),

    addonId: integer("addon_id").notNull(),

    isBaristaWay: boolean("is_barista_way").notNull().default(false),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    foreignKey({
      columns: [t.configId, t.productId],
      foreignColumns: [menuProducts.configId, menuProducts.id],
      name: "fk_menu_product_addons_product",
    })
      .onDelete("cascade")
      .onUpdate("cascade"),

    foreignKey({
      columns: [t.configId, t.addonId],
      foreignColumns: [menuAddons.configId, menuAddons.id],
      name: "fk_menu_product_addons_addon",
    })
      .onDelete("cascade")
      .onUpdate("cascade"),

    uniqueIndex("ix_menu_product_addons_pair").on(t.productId, t.addonId),

    index("ix_menu_product_addons_config").on(t.configId),

    index("ix_menu_product_addons_product").on(t.productId, t.sortOrder, t.id),

    index("ix_menu_product_addons_addon").on(t.addonId),

    check("ck_menu_product_addons_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuProductAddon = typeof menuProductAddons.$inferSelect;
