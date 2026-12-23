import { z } from "zod";
import {
  MENU_PRODUCT_PRICE_LIMITS,
  type MenuProductPrice,
} from "../../../models/menu/product-prices.ts";
import {
  nonNegativeInt,
  nullableSafeString,
  numericParam,
  uniquePositiveIds,
} from "./_helpers.ts";
import type { LocalizedText } from "./shared.ts";

export interface MenuProductPriceDto {
  readonly id: number;
  readonly name: LocalizedText | null;
  readonly price: number;
  readonly discount: number;
  readonly final: number;
}

export function toMenuProductPrice(row: MenuProductPrice): MenuProductPriceDto {
  return {
    id: row.id,
    name:
      row.nameEn !== null && row.nameAr !== null
        ? { en: row.nameEn, ar: row.nameAr }
        : null,
    price: row.price,
    discount: row.discount,
    final: row.final,
  };
}

export const menuProductPriceNameSchema = nullableSafeString(
  MENU_PRODUCT_PRICE_LIMITS.name.max
);

export const productPriceParamSchema = z.object({
  productId: numericParam(),
  id: numericParam(),
});

export const createMenuProductPriceInputSchema = z
  .object({
    nameEn: menuProductPriceNameSchema.optional().default(null),
    nameAr: menuProductPriceNameSchema.optional().default(null),
    price: nonNegativeInt(),
    discount: nonNegativeInt().optional().default(0),
  })
  .strict()
  .refine((input) => (input.nameEn === null) === (input.nameAr === null), {
    path: ["nameEn"],
  })
  .refine((input) => input.discount <= input.price, {
    path: ["discount"],
  });

export const updateMenuProductPriceInputSchema = z
  .object({
    nameEn: menuProductPriceNameSchema.optional(),
    nameAr: menuProductPriceNameSchema.optional(),
    price: nonNegativeInt().optional(),
    discount: nonNegativeInt().optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.nameEn !== undefined ||
      input.nameAr !== undefined ||
      input.price !== undefined ||
      input.discount !== undefined
  )
  .refine(
    (input) =>
      input.price === undefined ||
      input.discount === undefined ||
      input.discount <= input.price,
    { path: ["discount"] }
  );

export const reorderMenuProductPricesInputSchema = z
  .object({
    ids: uniquePositiveIds(),
  })
  .strict();

export type ProductPriceParam = z.infer<typeof productPriceParamSchema>;
export type CreateMenuProductPriceInput = z.infer<
  typeof createMenuProductPriceInputSchema
>;
export type UpdateMenuProductPriceInput = z.infer<
  typeof updateMenuProductPriceInputSchema
>;
export type ReorderMenuProductPricesInput = z.infer<
  typeof reorderMenuProductPricesInputSchema
>;
