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
import { menuCategories } from "./categories.ts";
import { menuConfig } from "./config.ts";

export const AVAILABILITY = ["in_stock", "out_of_stock"] as const;
export const BADGES = ["new", "top"] as const;

export type Availability = (typeof AVAILABILITY)[number];
export type Badge = (typeof BADGES)[number];

export const MENU_PRODUCT_LIMITS = {
  name: { min: 1, max: 120 },
  description: { max: 2000 },
  image: { max: 500 },
  availability: { max: 20 },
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

    categoryId: integer("category_id").references(() => menuCategories.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),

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

    image: varchar("image", { length: MENU_PRODUCT_LIMITS.image.max })
      .notNull()
      .default(""),

    availability: varchar("availability", {
      length: MENU_PRODUCT_LIMITS.availability.max,
      enum: AVAILABILITY,
    })
      .notNull()
      .default(AVAILABILITY[0]),

    badge: varchar("badge", {
      length: MENU_PRODUCT_LIMITS.badge.max,
      enum: BADGES,
    }),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("ix_menu_products_config").on(t.configId, t.sortOrder, t.id),

    index("ix_menu_products_config_category").on(
      t.configId,
      t.categoryId,
      t.sortOrder,
      t.id
    ),

    unique("uq_menu_products_config_id").on(t.configId, t.id),

    check(
      "ck_menu_products_availability",
      sql`${t.availability} IN (${sql.raw(AVAILABILITY.map((v) => `'${v}'`).join(", "))})`
    ),

    check(
      "ck_menu_products_badge",
      sql`${t.badge} IN (${sql.raw(BADGES.map((v) => `'${v}'`).join(", "))})`
    ),
    
    check("ck_menu_products_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuProduct = typeof menuProducts.$inferSelect;
