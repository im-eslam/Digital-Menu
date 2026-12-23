import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { CLIENT_LIMITS } from "../clients.ts";
import { menuConfig } from "./config.ts";
import { menuProducts } from "./products.ts";

export const menuSignatures = pgTable(
  "menu_signatures",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    configId: varchar("config_id", { length: CLIENT_LIMITS.id.max })
      .notNull()
      .references(() => menuConfig.clientId, {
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
  (t) => [
    uniqueIndex("ix_menu_signatures_product").on(t.productId),

    index("ix_menu_signatures_config").on(t.configId, t.sortOrder, t.id),
    
    check("ck_menu_signatures_sort_order", sql`${t.sortOrder} >= 0`),
  ]
);

export type MenuSignature = typeof menuSignatures.$inferSelect;
