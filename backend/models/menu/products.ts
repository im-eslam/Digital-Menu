import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients.ts";
import { menuCategories } from "./categories.ts";
import { menuConfig } from "./config.ts";

export const BADGES = ["new", "top"] as const;
export type Badge = (typeof BADGES)[number];

export const MENU_PRODUCT_LIMITS = {
  name: { min: 1, max: 120 },
  description: { max: 2000 },
  image: { max: 500 },
  badge: { max: 20 },
} as const;

export const menuProducts = pgTable(
  "menu_products",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    configId: varchar("config_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    categoryId: integer("category_id"),

    nameEn: varchar("name_en", {
      length: MENU_PRODUCT_LIMITS.name.max,
    }).notNull(),
    nameAr: varchar("name_ar", {
      length: MENU_PRODUCT_LIMITS.name.max,
    }).notNull(),

    descriptionEn: varchar("description_en", {
      length: MENU_PRODUCT_LIMITS.description.max,
    })
      .notNull()
      .default(""),
    descriptionAr: varchar("description_ar", {
      length: MENU_PRODUCT_LIMITS.description.max,
    })
      .notNull()
      .default(""),

    image: varchar("image", { length: MENU_PRODUCT_LIMITS.image.max }),

    isAvailable: boolean("is_available").notNull().default(true),

    badge: varchar("badge", {
      length: MENU_PRODUCT_LIMITS.badge.max,
      enum: BADGES,
    }),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    foreignKey({
      columns: [t.configId, t.categoryId],
      foreignColumns: [menuCategories.configId, menuCategories.id],
      name: "fk_menu_products_category",
    })
      .onDelete("no action")
      .onUpdate("cascade"),

    check(
      "ck_menu_products_name_min_length",
      sql`length(trim(${t.nameEn})) >= ${sql.raw(String(MENU_PRODUCT_LIMITS.name.min))} AND length(trim(${t.nameAr})) >= ${sql.raw(String(MENU_PRODUCT_LIMITS.name.min))}`
    ),

    check(
      "ck_menu_products_image",
      sql`${t.image} IS NULL OR length(trim(${t.image})) > 0`
    ),

    check(
      "ck_menu_products_badge",
      sql`${t.badge} IS NULL OR ${t.badge} IN (${sql.raw(BADGES.map((v) => `'${v}'`).join(", "))})`
    ),

    check("ck_menu_products_sort_order", sql`${t.sortOrder} >= 0`),

    unique("uq_menu_products_config_id").on(t.configId, t.id),

    index("ix_menu_products_config").on(t.configId, t.sortOrder, t.id),

    index("ix_menu_products_config_category").on(
      t.configId,
      t.categoryId,
      t.sortOrder,
      t.id
    ),
  ]
);

export type MenuProduct = typeof menuProducts.$inferSelect;
