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
import { AVAILABILITY, BADGES, MENU_LIMITS, enumCheck } from "./constants.ts";

export const menuProducts = pgTable(
  "menu_products",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientId: varchar("client_id", { length: CLIENT_LIMITS.id.max }).notNull(),
    categoryId: integer("category_id").notNull(),

    nameEn: varchar("name_en", { length: MENU_LIMITS.name.max }).notNull(),
    nameAr: varchar("name_ar", { length: MENU_LIMITS.name.max }).notNull(),

    descriptionEn: varchar("description_en", {
      length: MENU_LIMITS.description.max,
    })
      .notNull()
      .default(""),
    descriptionAr: varchar("description_ar", {
      length: MENU_LIMITS.description.max,
    })
      .notNull()
      .default(""),

    image: varchar("image", { length: MENU_LIMITS.image.max })
      .notNull()
      .default(""),

    availability: varchar("availability", {
      length: MENU_LIMITS.availability.max,
      enum: AVAILABILITY,
    })
      .notNull()
      .default(AVAILABILITY[0]),

    badge: varchar("badge", {
      length: MENU_LIMITS.badge.max,
      enum: BADGES,
    }),

    isSinglePrice: boolean("is_single_price").notNull().default(true),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    foreignKey({
      name: "menu_products_client_category_fk",
      columns: [t.clientId, t.categoryId],
      foreignColumns: [menuCategories.clientId, menuCategories.id],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    index("ix_menu_products_client").on(t.clientId, t.sortOrder, t.id),
    index("ix_menu_products_category").on(t.categoryId, t.sortOrder, t.id),
    unique("uq_menu_products_client_id").on(t.clientId, t.id),
    enumCheck("ck_menu_products_availability", t.availability, AVAILABILITY),
    enumCheck("ck_menu_products_badge", t.badge, BADGES),
    check("ck_menu_products_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuProduct = typeof menuProducts.$inferSelect;
