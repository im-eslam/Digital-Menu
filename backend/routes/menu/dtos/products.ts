import { z } from "zod";
import {
  BADGES,
  MENU_PRODUCT_LIMITS,
  type Badge,
  type MenuProduct,
} from "../../../models/menu/products.ts";
import {
  numericParam,
  positiveInt,
  safeString,
  uniquePositiveIds,
} from "./_helpers.ts";
import type { MenuProductAddonDto } from "./product-addons.ts";
import type { MenuProductPriceDto } from "./product-prices.ts";
import type { LocalizedText } from "./shared.ts";

export interface MenuProductDto {
  readonly id: number;
  readonly categoryId: number | null;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly image: string;
  readonly isAvailable: boolean;
  readonly badge: Badge | null;
  readonly prices: readonly MenuProductPriceDto[];
  readonly addons: readonly MenuProductAddonDto[];
  readonly related: readonly number[];
}

export interface MenuProductRelations {
  readonly prices?: readonly MenuProductPriceDto[];
  readonly addons?: readonly MenuProductAddonDto[];
  readonly related?: readonly number[];
}

export function toMenuProduct(
  row: MenuProduct,
  relations?: MenuProductRelations
): MenuProductDto {
  return {
    id: row.id,
    categoryId: row.categoryId,
    name: { en: row.nameEn, ar: row.nameAr },
    description: { en: row.descriptionEn, ar: row.descriptionAr },
    image: row.image,
    isAvailable: row.isAvailable,
    badge: row.badge,
    prices: relations?.prices ?? [],
    addons: relations?.addons ?? [],
    related: relations?.related ?? [],
  };
}

export const menuProductNameSchema = safeString(MENU_PRODUCT_LIMITS.name);
export const menuProductDescriptionSchema = safeString(
  MENU_PRODUCT_LIMITS.description
);
export const menuProductImageSchema = safeString(MENU_PRODUCT_LIMITS.image);
export const menuProductBadgeSchema = z.enum(BADGES).nullable();

export const productIdParamSchema = z.object({
  productId: numericParam(),
});

const categoryIdQuerySchema = z.union([
  z.literal("null").transform(() => null),
  numericParam(),
]);

export const listMenuProductsQuerySchema = z.object({
  categoryId: categoryIdQuerySchema.optional(),
});

export const createMenuProductInputSchema = z
  .object({
    categoryId: positiveInt().nullable().optional().default(null),
    nameEn: menuProductNameSchema,
    nameAr: menuProductNameSchema,
    descriptionEn: menuProductDescriptionSchema.optional().default(""),
    descriptionAr: menuProductDescriptionSchema.optional().default(""),
    image: menuProductImageSchema.optional().default(""),
    isAvailable: z.boolean().optional().default(true),
    badge: menuProductBadgeSchema.optional().default(null),
  })
  .strict();

export const updateMenuProductInputSchema = z
  .object({
    categoryId: positiveInt().nullable().optional(),
    nameEn: menuProductNameSchema.optional(),
    nameAr: menuProductNameSchema.optional(),
    descriptionEn: menuProductDescriptionSchema.optional(),
    descriptionAr: menuProductDescriptionSchema.optional(),
    image: menuProductImageSchema.optional(),
    isAvailable: z.boolean().optional(),
    badge: menuProductBadgeSchema.optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.categoryId !== undefined ||
      input.nameEn !== undefined ||
      input.nameAr !== undefined ||
      input.descriptionEn !== undefined ||
      input.descriptionAr !== undefined ||
      input.image !== undefined ||
      input.isAvailable !== undefined ||
      input.badge !== undefined
  );

export const reorderMenuProductsInputSchema = z
  .object({
    categoryId: positiveInt().nullable(),
    ids: uniquePositiveIds(),
  })
  .strict();

export type ProductIdParam = z.infer<typeof productIdParamSchema>;
export type ListMenuProductsQuery = z.infer<typeof listMenuProductsQuerySchema>;
export type CreateMenuProductInput = z.infer<
  typeof createMenuProductInputSchema
>;
export type UpdateMenuProductInput = z.infer<
  typeof updateMenuProductInputSchema
>;
export type ReorderMenuProductsInput = z.infer<
  typeof reorderMenuProductsInputSchema
>;
