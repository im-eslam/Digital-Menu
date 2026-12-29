import { z } from "zod";
import { MENU_PAIRING_LIMITS } from "../../../../models/menu-pairings.ts";
import {
  MAX_BULK_ITEMS,
  PG_INT_MAX,
  hasUniqueIds,
  nonNegativeInt,
  positiveInt,
  safeString,
  uniquePositiveIds,
} from "./_lib.ts";

const menuPairingNameSchema = safeString(MENU_PAIRING_LIMITS.name);
const pairingDiscountSchema = z.int().min(0).max(PG_INT_MAX);

const menuPairingItemInputSchema = z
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
    nameEn: menuPairingNameSchema,
    nameAr: menuPairingNameSchema,
    price: nonNegativeInt(),
    discount: pairingDiscountSchema.optional().default(0),
    isAvailable: z.boolean().optional().default(true),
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
  nameEn: menuPairingNameSchema.optional(),
  nameAr: menuPairingNameSchema.optional(),
  price: nonNegativeInt().optional(),
  discount: pairingDiscountSchema.optional(),
  isAvailable: z.boolean().optional(),
  items: pairingItemsListSchema.optional(),
};

function hasPairingUpdateField(input: {
  nameEn?: unknown;
  nameAr?: unknown;
  price?: unknown;
  discount?: unknown;
  isAvailable?: unknown;
  items?: unknown;
}): boolean {
  return (
    input.nameEn !== undefined ||
    input.nameAr !== undefined ||
    input.price !== undefined ||
    input.discount !== undefined ||
    input.isAvailable !== undefined ||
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

export type MenuPairingItemInput = z.infer<typeof menuPairingItemInputSchema>;
