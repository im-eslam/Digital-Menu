import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { menuPairings } from "./pairings.ts";
import { menuProducts } from "./products.ts";

export const menuPairingItems = pgTable(
  "menu_pairing_items",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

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

    quantity: integer("quantity").notNull().default(1),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    uniqueIndex("ix_menu_pairing_items_pair").on(t.pairingId, t.productId),

    index("ix_menu_pairing_items_pairing").on(t.pairingId, t.sortOrder, t.id),

    index("ix_menu_pairing_items_product").on(t.productId),

    check("ck_menu_pairing_items_quantity", sql`${t.quantity} >= 1`),

    check("ck_menu_pairing_items_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuPairingItem = typeof menuPairingItems.$inferSelect;
