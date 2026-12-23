import { z } from "zod";
import {
  MENU_ADDON_LIMITS,
  type MenuAddon,
} from "../../../models/menu/addons.ts";
import { nonNegativeInt, safeString } from "./_helpers.ts";
import type { LocalizedText } from "./shared.ts";

export interface MenuAddonDto {
  readonly id: number;
  readonly name: LocalizedText;
  readonly price: number;
  readonly isAvailable: boolean;
}

export function toMenuAddon(row: MenuAddon): MenuAddonDto {
  return {
    id: row.id,
    name: { en: row.nameEn, ar: row.nameAr },
    price: row.price,
    isAvailable: row.isAvailable,
  };
}

export const menuAddonNameSchema = safeString(MENU_ADDON_LIMITS.name);

export const createMenuAddonInputSchema = z
  .object({
    nameEn: menuAddonNameSchema,
    nameAr: menuAddonNameSchema,
    price: nonNegativeInt(),
    isAvailable: z.boolean().optional().default(true),
  })
  .strict();

export const updateMenuAddonInputSchema = z
  .object({
    nameEn: menuAddonNameSchema.optional(),
    nameAr: menuAddonNameSchema.optional(),
    price: nonNegativeInt().optional(),
    isAvailable: z.boolean().optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.nameEn !== undefined ||
      input.nameAr !== undefined ||
      input.price !== undefined ||
      input.isAvailable !== undefined
  );

export type CreateMenuAddonInput = z.infer<typeof createMenuAddonInputSchema>;
export type UpdateMenuAddonInput = z.infer<typeof updateMenuAddonInputSchema>;
