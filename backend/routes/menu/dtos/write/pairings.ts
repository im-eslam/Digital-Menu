import { z } from "zod";
import {
  hasUniqueIds,
  nonNegativeInt,
  positiveInt,
  uniquePositiveIds,
} from "./_helpers.ts";

export const menuPairingItemInputSchema = z
  .object({
    productId: positiveInt(),
    quantity: positiveInt().optional().default(1),
  })
  .strict();

const pairingItemsListSchema = z
  .array(menuPairingItemInputSchema)
  .min(1)
  .refine((items) => hasUniqueIds(items.map((item) => item.productId)))
  .refine(
    (items) => items.reduce((total, item) => total + item.quantity, 0) >= 2
  );

export const createMenuPairingInputSchema = z
  .object({
    price: nonNegativeInt(),
    discount: nonNegativeInt().optional().default(0),
    items: pairingItemsListSchema,
  })
  .strict()
  .refine((input) => input.discount <= input.price, {
    path: ["discount"],
  });

export const updateMenuPairingInputSchema = z
  .object({
    price: nonNegativeInt().optional(),
    discount: nonNegativeInt().optional(),
    items: pairingItemsListSchema.optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.price !== undefined ||
      input.discount !== undefined ||
      input.items !== undefined
  )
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

export type MenuPairingItemInput = z.infer<typeof menuPairingItemInputSchema>;
export type CreateMenuPairingInput = z.infer<
  typeof createMenuPairingInputSchema
>;
export type UpdateMenuPairingInput = z.infer<
  typeof updateMenuPairingInputSchema
>;
export type ReorderMenuPairingsInput = z.infer<
  typeof reorderMenuPairingsInputSchema
>;
