import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  primaryKey,
} from "drizzle-orm/pg-core";
import { menuPairings } from "./pairings.ts";
import { menuProducts } from "./products.ts";

export const menuPairingItems = pgTable(
  "menu_pairing_items",
  {
    pairingId: integer("pairing_id")
      .notNull()
      .references(() => menuPairings.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    productId: integer("product_id")
      .notNull()
      .references(() => menuProducts.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.pairingId, t.productId] }),
    index("ix_menu_pairing_items_pairing").on(
      t.pairingId,
      t.sortOrder,
      t.productId
    ),
    index("ix_menu_pairing_items_product").on(t.productId),
    check("ck_menu_pairing_items_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuPairingItem = typeof menuPairingItems.$inferSelect;
