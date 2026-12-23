import { z } from "zod";
import type { MenuPairing } from "../../../models/menu/pairings.ts";
import {
  hasUniqueIds,
  nonNegativeInt,
  positiveInt,
  uniquePositiveIds,
} from "./_helpers.ts";
import type { MenuPairingItemDto } from "./pairing-items.ts";

export interface MenuPairingDto {
  readonly id: number;
  readonly items: readonly MenuPairingItemDto[];
  readonly price: number;
  readonly discount: number;
  readonly final: number;
}

export function toMenuPairing(
  row: MenuPairing,
  items: readonly MenuPairingItemDto[] = []
): MenuPairingDto {
  return {
    id: row.id,
    items,
    price: row.price,
    discount: row.discount,
    final: row.final,
  };
}

const createPairingItemSchema = z
  .object({
    productId: positiveInt(),
    quantity: positiveInt().optional().default(1),
  })
  .strict();

export const createMenuPairingInputSchema = z
  .object({
    price: nonNegativeInt(),
    discount: nonNegativeInt().optional().default(0),
    items: z.array(createPairingItemSchema).min(1),
  })
  .strict()
  .refine((input) => input.discount <= input.price, {
    path: ["discount"],
  })
  .refine((input) => hasUniqueIds(input.items.map((item) => item.productId)), {
    path: ["items"],
  })
  .refine(
    (input) =>
      input.items.reduce((total, item) => total + item.quantity, 0) >= 2,
    { path: ["items"] }
  );

export const updateMenuPairingInputSchema = z
  .object({
    price: nonNegativeInt().optional(),
    discount: nonNegativeInt().optional(),
  })
  .strict()
  .refine((input) => input.price !== undefined || input.discount !== undefined)
  .refine(
    (input) =>
      input.price === undefined ||
      input.discount === undefined ||
      input.discount <= input.price,
    { path: ["discount"] }
  );

export const reorderMenuPairingsInputSchema = z
  .object({
    ids: uniquePositiveIds(),
  })
  .strict();

export type CreateMenuPairingInput = z.infer<
  typeof createMenuPairingInputSchema
>;
export type UpdateMenuPairingInput = z.infer<
  typeof updateMenuPairingInputSchema
>;
export type ReorderMenuPairingsInput = z.infer<
  typeof reorderMenuPairingsInputSchema
>;
