import { z } from "zod";
import {
  MENU_CONFIG_LIMITS,
  type MenuConfig,
} from "../../../models/menu/config.ts";
import { safeString } from "./_helpers.ts";

export interface MenuConfigDto {
  readonly currency: string;
  readonly updatedAt: string;
}

export function toMenuConfig(row: MenuConfig): MenuConfigDto {
  return {
    currency: row.currency,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const menuCurrencySchema = safeString(MENU_CONFIG_LIMITS.currency);

export const createMenuConfigInputSchema = z
  .object({
    currency: menuCurrencySchema,
  })
  .strict();

export const updateMenuConfigInputSchema = z
  .object({
    currency: menuCurrencySchema,
  })
  .strict();

export type CreateMenuConfigInput = z.infer<typeof createMenuConfigInputSchema>;
export type UpdateMenuConfigInput = z.infer<typeof updateMenuConfigInputSchema>;
