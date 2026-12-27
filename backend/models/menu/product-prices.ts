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
import { CLIENT_LIMITS } from "../clients.ts";
import { menuConfig } from "./config.ts";
import { menuProducts } from "./products.ts";

export const MENU_PRODUCT_PRICE_LIMITS = {
  name: { min: 1, max: 60 },
} as const;

export const menuProductPrices = pgTable(
  "menu_product_prices",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    configId: varchar("config_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    productId: integer("product_id").notNull(),

    nameEn: varchar("name_en", { length: MENU_PRODUCT_PRICE_LIMITS.name.max }),
    nameAr: varchar("name_ar", { length: MENU_PRODUCT_PRICE_LIMITS.name.max }),

    price: integer("price").notNull(),
    discount: integer("discount").notNull().default(0),
    final: integer("final")
      .notNull()
      .generatedAlwaysAs(sql`price - discount`),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    foreignKey({
      columns: [t.configId, t.productId],
      foreignColumns: [menuProducts.configId, menuProducts.id],
      name: "fk_menu_product_prices_product",
    })
      .onDelete("cascade")
      .onUpdate("cascade"),

    index("ix_menu_product_prices_config").on(t.configId),

    index("ix_menu_product_prices_product").on(t.productId, t.sortOrder, t.id),

    uniqueIndex("ix_menu_product_prices_single_unlabeled")
      .on(t.productId)
      .where(sql`${t.nameEn} IS NULL`),

    check(
      "ck_menu_product_prices_name_pair",
      sql`(${t.nameEn} IS NULL) = (${t.nameAr} IS NULL)`
    ),

    check(
      "ck_menu_product_prices_name_min_length",
      sql`${t.nameEn} IS NULL OR (length(trim(${t.nameEn})) >= ${sql.raw(String(MENU_PRODUCT_PRICE_LIMITS.name.min))} AND length(trim(${t.nameAr})) >= ${sql.raw(String(MENU_PRODUCT_PRICE_LIMITS.name.min))})`
    ),

    check("ck_menu_product_prices_price", sql`${t.price} >= 0`),

    check(
      "ck_menu_product_prices_discount",
      sql`${t.discount} >= 0 AND ${t.discount} <= ${t.price}`
    ),

    check("ck_menu_product_prices_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuProductPrice = typeof menuProductPrices.$inferSelect;
