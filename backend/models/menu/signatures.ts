import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients.ts";
import { menuProducts } from "./products.ts";

export const menuSignatures = pgTable(
  "menu_signatures",
  {
    clientId: varchar("client_id", { length: CLIENT_LIMITS.id.max }).notNull(),
    productId: integer("product_id").primaryKey(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    foreignKey({
      name: "menu_signatures_client_product_fk",
      columns: [t.clientId, t.productId],
      foreignColumns: [menuProducts.clientId, menuProducts.id],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    index("ix_menu_signatures_client").on(t.clientId, t.sortOrder, t.productId),
    check("ck_menu_signatures_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuSignature = typeof menuSignatures.$inferSelect;
