import { z } from "zod";
import type { MenuPairingItem } from "../../../models/menu/pairing-items.ts";
import { numericParam, positiveInt, uniquePositiveIds } from "./_helpers.ts";

export interface MenuPairingItemDto {
  readonly id: number;
  readonly productId: number;
  readonly quantity: number;
}

export function toMenuPairingItem(row: MenuPairingItem): MenuPairingItemDto {
  return {
    id: row.id,
    productId: row.productId,
    quantity: row.quantity,
  };
}

export const pairingItemParamSchema = z.object({
  id: numericParam(),
  productId: numericParam(),
});

export const addMenuPairingItemInputSchema = z
  .object({
    productId: positiveInt(),
    quantity: positiveInt().optional().default(1),
  })
  .strict();

export const updateMenuPairingItemInputSchema = z
  .object({
    quantity: positiveInt(),
  })
  .strict();

export const reorderMenuPairingItemsInputSchema = z
  .object({
    productIds: uniquePositiveIds(),
  })
  .strict();

export type PairingItemParam = z.infer<typeof pairingItemParamSchema>;
export type AddMenuPairingItemInput = z.infer<
  typeof addMenuPairingItemInputSchema
>;
export type UpdateMenuPairingItemInput = z.infer<
  typeof updateMenuPairingItemInputSchema
>;
export type ReorderMenuPairingItemsInput = z.infer<
  typeof reorderMenuPairingItemsInputSchema
>;
