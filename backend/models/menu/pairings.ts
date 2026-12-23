import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients.ts";
import { menuConfig } from "./config.ts";

export const menuPairings = pgTable(
  "menu_pairings",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientId: varchar("client_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    price: integer("price").notNull(),
    discount: integer("discount").notNull().default(0),
    final: integer("final")
      .notNull()
      .generatedAlwaysAs(sql`price - discount`),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("ix_menu_pairings_client").on(t.clientId, t.sortOrder, t.id),
    unique("uq_menu_pairings_client_id").on(t.clientId, t.id),
    check("ck_menu_pairings_price", sql`${t.price} >= 0`),
    check(
      "ck_menu_pairings_discount",
      sql`${t.discount} >= 0 AND ${t.discount} <= ${t.price}`
    ),
    check("ck_menu_pairings_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuPairing = typeof menuPairings.$inferSelect;
