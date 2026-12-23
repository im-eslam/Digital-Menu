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
import { MENU_LIMITS } from "./constants.ts";
import { menuProducts } from "./products.ts";

export const menuPriceOptions = pgTable(
  "menu_price_options",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientId: varchar("client_id", { length: CLIENT_LIMITS.id.max }).notNull(),
    productId: integer("product_id").notNull(),

    nameEn: varchar("name_en", { length: MENU_LIMITS.priceOptionName.max }),
    nameAr: varchar("name_ar", { length: MENU_LIMITS.priceOptionName.max }),

    price: integer("price").notNull(),
    discount: integer("discount").notNull().default(0),
    final: integer("final")
      .notNull()
      .generatedAlwaysAs(sql`price - discount`),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    foreignKey({
      name: "menu_price_options_client_product_fk",
      columns: [t.clientId, t.productId],
      foreignColumns: [menuProducts.clientId, menuProducts.id],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    index("ix_menu_price_options_client").on(
      t.clientId,
      t.productId,
      t.sortOrder,
      t.id
    ),
    index("ix_menu_price_options_product").on(t.productId, t.sortOrder, t.id),
    check("ck_menu_price_options_price", sql`${t.price} >= 0`),
    check(
      "ck_menu_price_options_discount",
      sql`${t.discount} >= 0 AND ${t.discount} <= ${t.price}`
    ),
    check("ck_menu_price_options_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuPriceOption = typeof menuPriceOptions.$inferSelect;
