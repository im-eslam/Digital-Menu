import { z } from "zod";
import type { MenuProductAddon } from "../../../models/menu/product-addons.ts";
import { numericParam, positiveInt, uniquePositiveIds } from "./_helpers.ts";

export interface MenuProductAddonDto {
  readonly id: number;
  readonly addonId: number;
  readonly isBaristaWay: boolean;
}

export function toMenuProductAddon(row: MenuProductAddon): MenuProductAddonDto {
  return {
    id: row.id,
    addonId: row.addonId,
    isBaristaWay: row.isBaristaWay,
  };
}

export const productAddonParamSchema = z.object({
  productId: numericParam(),
  addonId: numericParam(),
});

export const linkMenuProductAddonInputSchema = z
  .object({
    addonId: positiveInt(),
    isBaristaWay: z.boolean().optional().default(false),
  })
  .strict();

export const updateMenuProductAddonInputSchema = z
  .object({
    isBaristaWay: z.boolean(),
  })
  .strict();

export const reorderMenuProductAddonsInputSchema = z
  .object({
    addonIds: uniquePositiveIds(),
  })
  .strict();

export type ProductAddonParam = z.infer<typeof productAddonParamSchema>;
export type LinkMenuProductAddonInput = z.infer<
  typeof linkMenuProductAddonInputSchema
>;
export type UpdateMenuProductAddonInput = z.infer<
  typeof updateMenuProductAddonInputSchema
>;
export type ReorderMenuProductAddonsInput = z.infer<
  typeof reorderMenuProductAddonsInputSchema
>;
