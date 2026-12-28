import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { menuConfig } from "./menu-config.ts";
import { menuProducts } from "./menu-products.ts";

export const menuProductRelated = pgTable(
  "menu_product_related",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    configId: integer("config_id")
      .notNull()
      .references(() => menuConfig.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    productId: integer("product_id").notNull(),

    relatedProductId: integer("related_product_id").notNull(),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    foreignKey({
      columns: [t.configId, t.productId],
      foreignColumns: [menuProducts.configId, menuProducts.id],
      name: "fk_menu_product_related_product",
    })
      .onDelete("cascade")
      .onUpdate("cascade"),

    foreignKey({
      columns: [t.configId, t.relatedProductId],
      foreignColumns: [menuProducts.configId, menuProducts.id],
      name: "fk_menu_product_related_target",
    })
      .onDelete("cascade")
      .onUpdate("cascade"),

    check(
      "ck_menu_product_related_no_self",
      sql`${t.productId} <> ${t.relatedProductId}`
    ),

    check("ck_menu_product_related_sort_order", sql`${t.sortOrder} >= 0`),

    uniqueIndex("ix_menu_product_related_pair").on(
      t.productId,
      t.relatedProductId
    ),

    index("ix_menu_product_related_config").on(t.configId),

    index("ix_menu_product_related_product").on(t.productId, t.sortOrder, t.id),

    index("ix_menu_product_related_target").on(t.relatedProductId),
  ]
);

export type MenuProductRelated = typeof menuProductRelated.$inferSelect;
