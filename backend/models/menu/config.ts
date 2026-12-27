import { sql } from "drizzle-orm";
import { check, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import { CLIENT_LIMITS, clients } from "../clients/clients.ts";

export const MENU_CONFIG_LIMITS = {
  currency: { min: 3, max: 3, pattern: /^[A-Z]{3}$/ },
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

    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "ck_menu_config_currency_min_length",
      sql`length(trim(${t.currency})) >= ${sql.raw(String(MENU_CONFIG_LIMITS.currency.min))}`
    ),
    check(
      "ck_menu_config_currency_pattern",
      sql`${t.currency} ~ '${sql.raw(MENU_CONFIG_LIMITS.currency.pattern.source)}'`
    ),
  ]
);

export type MenuConfig = typeof menuConfig.$inferSelect;
