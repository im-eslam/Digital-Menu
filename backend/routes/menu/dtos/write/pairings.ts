import { z } from "zod";
import {
  MAX_BULK_ITEMS,
  PG_INT_MAX,
  hasUniqueIds,
  nonNegativeInt,
  positiveInt,
  uniquePositiveIds,
} from "./_helpers.ts";

const pairingDiscountSchema = z.int().min(0).max(PG_INT_MAX);

export const menuPairingItemInputSchema = z
  .object({
    productId: positiveInt(),
    quantity: positiveInt().optional().default(1),
  })
  .strict();

const pairingItemsListSchema = z
  .array(menuPairingItemInputSchema)
  .min(1)
  .max(MAX_BULK_ITEMS)
  .refine((items) => hasUniqueIds(items.map((item) => item.productId)))
  .refine(
    (items) => items.reduce((total, item) => total + item.quantity, 0) >= 2
  );

export const createMenuPairingInputSchema = z
  .object({
    price: nonNegativeInt(),
    discount: pairingDiscountSchema.optional().default(0),
    items: pairingItemsListSchema,
  })
  .strict()
  .refine((input) => input.discount <= input.price, {
    path: ["discount"],
  });

export const createManyMenuPairingsInputSchema = z
  .object({
    items: z.array(createMenuPairingInputSchema).min(1).max(MAX_BULK_ITEMS),
  })
  .strict();

const updatePairingFieldsShape = {
  price: nonNegativeInt().optional(),
  discount: pairingDiscountSchema.optional(),
  items: pairingItemsListSchema.optional(),
};

function hasPairingUpdateField(input: {
  price?: unknown;
  discount?: unknown;
  items?: unknown;
}): boolean {
  return (
    input.price !== undefined ||
    input.discount !== undefined ||
    input.items !== undefined
  );
}

function hasValidPairingDiscount(input: {
  price?: number;
  discount?: number;
}): boolean {
  return (
    input.price === undefined ||
    input.discount === undefined ||
    input.discount <= input.price
  );
}

export const updateMenuPairingInputSchema = z
  .object(updatePairingFieldsShape)
  .strict()
  .refine(hasPairingUpdateField)
  .refine(hasValidPairingDiscount, { path: ["discount"] });

const updateMenuPairingItemSchema = z
  .object({
    id: positiveInt(),
    ...updatePairingFieldsShape,
  })
  .strict()
  .refine(hasPairingUpdateField)
  .refine(hasValidPairingDiscount, { path: ["discount"] });

export const updateManyMenuPairingsInputSchema = z
  .object({
    items: z
      .array(updateMenuPairingItemSchema)
      .min(1)
      .max(MAX_BULK_ITEMS)
      .refine((items) => hasUniqueIds(items.map((item) => item.id))),
  })
  .strict();

export const reorderMenuPairingsInputSchema = z
  .object({
    ids: uniquePositiveIds(),
  })
  .strict();

export type MenuPairingItemInput = z.infer<typeof menuPairingItemInputSchema>;
export type CreateMenuPairingInput = z.infer<
  typeof createMenuPairingInputSchema
>;
export type CreateManyMenuPairingsInput = z.infer<
  typeof createManyMenuPairingsInputSchema
>;
export type UpdateMenuPairingInput = z.infer<
  typeof updateMenuPairingInputSchema
>;
export type UpdateMenuPairingItemInput = z.infer<
  typeof updateMenuPairingItemSchema
>;
export type UpdateManyMenuPairingsInput = z.infer<
  typeof updateManyMenuPairingsInputSchema
>;
export type ReorderMenuPairingsInput = z.infer<
  typeof reorderMenuPairingsInputSchema
>;
