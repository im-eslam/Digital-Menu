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
import { menuPairings } from "./pairings.ts";
import { menuProducts } from "./products.ts";

export const menuPairingItems = pgTable(
  "menu_pairing_items",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    configId: varchar("config_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    pairingId: integer("pairing_id").notNull(),

    productId: integer("product_id").notNull(),

    quantity: integer("quantity").notNull().default(1),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    foreignKey({
      columns: [t.configId, t.pairingId],
      foreignColumns: [menuPairings.configId, menuPairings.id],
      name: "fk_menu_pairing_items_pairing",
    })
      .onDelete("cascade")
      .onUpdate("cascade"),

    foreignKey({
      columns: [t.configId, t.productId],
      foreignColumns: [menuProducts.configId, menuProducts.id],
      name: "fk_menu_pairing_items_product",
    })
      .onDelete("cascade")
      .onUpdate("cascade"),

    uniqueIndex("ix_menu_pairing_items_pair").on(t.pairingId, t.productId),

    index("ix_menu_pairing_items_config").on(t.configId),

    index("ix_menu_pairing_items_pairing").on(t.pairingId, t.sortOrder, t.id),

    index("ix_menu_pairing_items_product").on(t.productId),

    check("ck_menu_pairing_items_quantity", sql`${t.quantity} >= 1`),

    check("ck_menu_pairing_items_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuPairingItem = typeof menuPairingItems.$inferSelect;
