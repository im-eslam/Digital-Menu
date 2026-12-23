import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients.ts";
import { menuProducts } from "./products.ts";

export const menuProductRelated = pgTable(
  "menu_product_related",
  {
    clientId: varchar("client_id", { length: CLIENT_LIMITS.id.max }).notNull(),
    productId: integer("product_id").notNull(),

    relatedProductId: integer("related_product_id")
      .notNull()
      .references(() => menuProducts.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.relatedProductId] }),
    foreignKey({
      name: "menu_product_related_client_product_fk",
      columns: [t.clientId, t.productId],
      foreignColumns: [menuProducts.clientId, menuProducts.id],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    index("ix_menu_product_related_client").on(
      t.clientId,
      t.productId,
      t.sortOrder,
      t.relatedProductId
    ),
    check(
      "ck_menu_product_related_no_self",
      sql`${t.productId} <> ${t.relatedProductId}`
    ),
    check("ck_menu_product_related_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuProductRelated = typeof menuProductRelated.$inferSelect;
