import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  varchar,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS, clients } from "./clients.ts";

export const AVAILABILITY = ["in_stock", "out_of_stock"] as const;
export const PRICING_TYPE = ["single", "multiple"] as const;
export const BADGES = ["new", "top"] as const;

export const MENU_LIMITS = {
  name: { max: 120 },
  description: { max: 2000 },
  image: { max: 255 },
  currency: { max: 10 },
  priceOptionName: { max: 60 },
} as const;

function enumCheck(
  constraintName: string,
  column: AnyPgColumn,
  values: readonly string[]
) {
  return check(
    constraintName,
    sql`${column} IN (${sql.join(
      values.map((v) => sql.raw(`'${v}'`)),
      sql`, `
    )})`
  );
}

export const menuConfig = pgTable("menu_config", {
  clientSlug: varchar("client_slug", { length: CLIENT_LIMITS.slug.max })
    .primaryKey()
    .references(() => clients.slug, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),

  currency: varchar("currency", { length: MENU_LIMITS.currency.max }).notNull(),

  popupEnabled: boolean("popup_enabled").notNull().default(false),
  popupImage: varchar("popup_image", { length: MENU_LIMITS.image.max }),
  popupDelaySeconds: integer("popup_delay_seconds").notNull().default(1),

  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const menuCategories = pgTable(
  "menu_categories",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientSlug: varchar("client_slug", { length: CLIENT_LIMITS.slug.max })
      .notNull()
      .references(() => clients.slug, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    nameEn: varchar("name_en", { length: MENU_LIMITS.name.max }).notNull(),
    nameAr: varchar("name_ar", { length: MENU_LIMITS.name.max }).notNull(),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("ix_menu_categories_client").on(t.clientSlug, t.sortOrder)]
);

export const menuProducts = pgTable(
  "menu_products",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientSlug: varchar("client_slug", { length: CLIENT_LIMITS.slug.max })
      .notNull()
      .references(() => clients.slug, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    categoryId: integer("category_id")
      .notNull()
      .references(() => menuCategories.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    nameEn: varchar("name_en", { length: MENU_LIMITS.name.max }).notNull(),
    nameAr: varchar("name_ar", { length: MENU_LIMITS.name.max }).notNull(),

    descriptionEn: text("description_en").notNull().default(""),
    descriptionAr: text("description_ar").notNull().default(""),

    image: varchar("image", { length: MENU_LIMITS.image.max }).notNull(),

    availability: varchar("availability", { length: 20, enum: AVAILABILITY })
      .notNull()
      .default(AVAILABILITY[0]),

    badge: varchar("badge", { length: 20, enum: BADGES }),

    pricingType: varchar("pricing_type", { length: 20, enum: PRICING_TYPE })
      .notNull()
      .default(PRICING_TYPE[0]),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("ix_menu_products_client").on(t.clientSlug, t.sortOrder),
    index("ix_menu_products_category").on(t.categoryId, t.sortOrder),
    enumCheck("ck_menu_products_availability", t.availability, AVAILABILITY),
    enumCheck("ck_menu_products_pricing_type", t.pricingType, PRICING_TYPE),
    enumCheck("ck_menu_products_badge", t.badge, BADGES),
  ]
);

export const menuAddons = pgTable(
  "menu_addons",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientSlug: varchar("client_slug", { length: CLIENT_LIMITS.slug.max })
      .notNull()
      .references(() => clients.slug, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    nameEn: varchar("name_en", { length: MENU_LIMITS.name.max }).notNull(),
    nameAr: varchar("name_ar", { length: MENU_LIMITS.name.max }).notNull(),

    price: integer("price").notNull(),
  },
  (t) => [index("ix_menu_addons_client").on(t.clientSlug)]
);

export const menuSignatures = pgTable(
  "menu_signatures",
  {
    clientSlug: varchar("client_slug", { length: CLIENT_LIMITS.slug.max })
      .notNull()
      .references(() => clients.slug, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    productId: integer("product_id")
      .primaryKey()
      .references(() => menuProducts.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("ix_menu_signatures_client").on(t.clientSlug, t.sortOrder)]
);

export const menuPairings = pgTable(
  "menu_pairings",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    clientSlug: varchar("client_slug", { length: CLIENT_LIMITS.slug.max })
      .notNull()
      .references(() => clients.slug, {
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
    index("ix_menu_pairings_client").on(t.clientSlug, t.sortOrder),
    check("ck_menu_pairings_discount_valid", sql`${t.discount} <= ${t.price}`),
  ]
);

export const priceOptions = pgTable(
  "price_options",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    productId: integer("product_id")
      .notNull()
      .references(() => menuProducts.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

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
    index("ix_price_options_product").on(t.productId, t.sortOrder),
    check("ck_price_options_discount_valid", sql`${t.discount} <= ${t.price}`),
  ]
);

export const productAddons = pgTable(
  "product_addons",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => menuProducts.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    addonId: integer("addon_id")
      .notNull()
      .references(() => menuAddons.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    isBaristaWay: boolean("is_barista_way").notNull().default(false),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.productId, t.addonId] })]
);

export const productRelated = pgTable(
  "product_related",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => menuProducts.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    relatedProductId: integer("related_product_id")
      .notNull()
      .references(() => menuProducts.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.productId, t.relatedProductId] })]
);

export const pairingItems = pgTable(
  "pairing_items",
  {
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

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.pairingId, t.productId] })]
);
