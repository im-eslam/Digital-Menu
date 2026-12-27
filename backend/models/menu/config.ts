import { sql } from "drizzle-orm";
import { check, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import { CLIENT_LIMITS, clients } from "../clients/clients.ts";

export const MENU_CONFIG_LIMITS = {
  currency: { min: 1, max: 10 },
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
      "ck_menu_config_currency_nonempty",
      sql`length(trim(${t.currency})) > 0`
    ),
  ]
);

export type MenuConfig = typeof menuConfig.$inferSelect;
