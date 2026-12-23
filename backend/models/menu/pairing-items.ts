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
import { menuPairings } from "./pairings.ts";
import { menuProducts } from "./products.ts";

export const menuPairingItems = pgTable(
  "menu_pairing_items",
  {
    clientId: varchar("client_id", { length: CLIENT_LIMITS.id.max }).notNull(),
    pairingId: integer("pairing_id").notNull(),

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
    foreignKey({
      name: "menu_pairing_items_client_pairing_fk",
      columns: [t.clientId, t.pairingId],
      foreignColumns: [menuPairings.clientId, menuPairings.id],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    index("ix_menu_pairing_items_client").on(
      t.clientId,
      t.pairingId,
      t.sortOrder,
      t.productId
    ),
    check("ck_menu_pairing_items_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuPairingItem = typeof menuPairingItems.$inferSelect;
