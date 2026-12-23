import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  pgTable,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS, clients } from "../clients.ts";

export const MENU_CONFIG_LIMITS = {
  currency: { min: 1, max: 10 },
  popupImage: { max: 500 },
} as const;

export const menuConfig = pgTable(
  "menu_config",
  {
    clientId: varchar("client_id", { length: CLIENT_LIMITS.id.max })
      .primaryKey()
      .references(() => clients.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    currency: varchar("currency", {
      length: MENU_CONFIG_LIMITS.currency.max,
    }).notNull(),

    popupEnabled: boolean("popup_enabled").notNull().default(false),
    popupImage: varchar("popup_image", {
      length: MENU_CONFIG_LIMITS.popupImage.max,
    }),
    popupDelaySeconds: integer("popup_delay_seconds").notNull().default(1),

    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "ck_menu_config_currency_nonempty",
      sql`length(trim(${t.currency})) > 0`
    ),

    check("ck_menu_config_popup_delay", sql`${t.popupDelaySeconds} >= 0`),

    check(
      "ck_menu_config_popup_image_nonempty",
      sql`${t.popupImage} IS NULL OR length(trim(${t.popupImage})) > 0`
    ),

    check(
      "ck_menu_config_popup_requires_image",
      sql`NOT ${t.popupEnabled} OR ${t.popupImage} IS NOT NULL`
    ),
  ]
);

export type MenuConfig = typeof menuConfig.$inferSelect;
