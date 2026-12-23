import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { menuProducts } from "./products.ts";

export const menuProductRelated = pgTable(
  "menu_product_related",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    productId: integer("product_id")
      .notNull()
      .references(() => menuProducts.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    relatedProductId: integer("related_product_id")
      .notNull()
      .references(() => menuProducts.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    uniqueIndex("ix_menu_product_related_pair").on(
      t.productId,
      t.relatedProductId
    ),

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
