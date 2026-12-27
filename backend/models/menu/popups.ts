import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  pgTable,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients/clients.ts";
import { menuConfig } from "./config.ts";

export const MENU_POPUP_LIMITS = {
  image: { max: 500 },
  targetUrl: { max: 500 },
} as const;

export const menuPopups = pgTable(
  "menu_popups",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    configId: varchar("config_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    enabled: boolean("enabled").notNull().default(false),
    image: varchar("image", { length: MENU_POPUP_LIMITS.image.max }),
    targetUrl: varchar("target_url", {
      length: MENU_POPUP_LIMITS.targetUrl.max,
    }),
    delaySeconds: integer("delay_seconds").notNull().default(1),
  },
  (t) => [
    uniqueIndex("ix_menu_popups_config").on(t.configId),

    check("ck_menu_popups_delay", sql`${t.delaySeconds} >= 0`),

    check(
      "ck_menu_popups_image_nonempty",
      sql`${t.image} IS NULL OR length(trim(${t.image})) > 0`
    ),

    check(
      "ck_menu_popups_target_url_nonempty",
      sql`${t.targetUrl} IS NULL OR length(trim(${t.targetUrl})) > 0`
    ),

    check(
      "ck_menu_popups_enabled_requires_image",
      sql`NOT ${t.enabled} OR ${t.image} IS NOT NULL`
    ),
  ]
);

export type MenuPopup = typeof menuPopups.$inferSelect;
