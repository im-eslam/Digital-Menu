import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients/clients.ts";
import { menuConfig } from "./config.ts";
import { menuProducts } from "./products.ts";

export const menuProductRelated = pgTable(
  "menu_product_related",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    configId: varchar("config_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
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

    uniqueIndex("ix_menu_product_related_pair").on(
      t.productId,
      t.relatedProductId
    ),

    index("ix_menu_product_related_config").on(t.configId),

    index("ix_menu_product_related_product").on(t.productId, t.sortOrder, t.id),

    index("ix_menu_product_related_target").on(t.relatedProductId),

    check(
      "ck_menu_product_related_no_self",
      sql`${t.productId} <> ${t.relatedProductId}`
    ),

    check("ck_menu_product_related_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuProductRelated = typeof menuProductRelated.$inferSelect;
