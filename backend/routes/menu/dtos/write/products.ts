import { z } from "zod";
import { MENU_PRODUCT_PRICE_LIMITS } from "../../../../models/menu/product-prices.ts";
import {
  BADGES,
  MENU_PRODUCT_LIMITS,
} from "../../../../models/menu/products.ts";
import {
  hasUniqueIds,
  nonNegativeInt,
  nullableSafeString,
  numericParam,
  positiveInt,
  safeString,
  uniquePositiveIds,
} from "./_helpers.ts";

export const menuProductNameSchema = safeString(MENU_PRODUCT_LIMITS.name);
export const menuProductDescriptionSchema = safeString(
  MENU_PRODUCT_LIMITS.description
);
export const menuProductImageSchema = safeString(MENU_PRODUCT_LIMITS.image);
export const menuProductBadgeSchema = z.enum(BADGES).nullable();
export const menuProductPriceNameSchema = nullableSafeString(
  MENU_PRODUCT_PRICE_LIMITS.name.max
);

function hasValidPriceLabeling(
  prices: readonly { nameEn: string | null }[]
): boolean {
  const unlabeledCount = prices.filter((price) => price.nameEn === null).length;
  return unlabeledCount === 0 || (unlabeledCount === 1 && prices.length === 1);
}

const baseProductPriceShape = {
  nameEn: menuProductPriceNameSchema.optional().default(null),
  nameAr: menuProductPriceNameSchema.optional().default(null),
  price: nonNegativeInt(),
  discount: nonNegativeInt().optional().default(0),
};

export const createMenuProductPriceInputSchema = z
  .object(baseProductPriceShape)
  .strict()
  .refine((input) => (input.nameEn === null) === (input.nameAr === null), {
    path: ["nameEn"],
  })
  .refine((input) => input.discount <= input.price, {
    path: ["discount"],
  });

export const syncMenuProductPriceInputSchema = z
  .object({
    id: positiveInt().optional(),
    ...baseProductPriceShape,
  })
  .strict()
  .refine((input) => (input.nameEn === null) === (input.nameAr === null), {
    path: ["nameEn"],
  })
  .refine((input) => input.discount <= input.price, {
    path: ["discount"],
  });

const createPricesListSchema = z
  .array(createMenuProductPriceInputSchema)
  .min(1)
  .refine(hasValidPriceLabeling);

const syncPricesListSchema = z
  .array(syncMenuProductPriceInputSchema)
  .min(1)
  .refine(hasValidPriceLabeling)
  .refine((prices) =>
    hasUniqueIds(
      prices
        .map((price) => price.id)
        .filter((id): id is number => id !== undefined)
    )
  );

export const menuProductAddonInputSchema = z
  .object({
    addonId: positiveInt(),
    isBaristaWay: z.boolean().optional().default(false),
  })
  .strict();

const productAddonsListSchema = z
  .array(menuProductAddonInputSchema)
  .refine((addons) => hasUniqueIds(addons.map((addon) => addon.addonId)));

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
    prices: createPricesListSchema,
    addons: productAddonsListSchema.optional().default([]),
    related: uniquePositiveIds().optional().default([]),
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
    prices: syncPricesListSchema.optional(),
    addons: productAddonsListSchema.optional(),
    related: uniquePositiveIds().optional(),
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
      input.badge !== undefined ||
      input.prices !== undefined ||
      input.addons !== undefined ||
      input.related !== undefined
  );

export const reorderMenuProductsInputSchema = z
  .object({
    categoryId: positiveInt().nullable(),
    ids: uniquePositiveIds(),
  })
  .strict();

export type ListMenuProductsQuery = z.infer<typeof listMenuProductsQuerySchema>;
export type CreateMenuProductPriceInput = z.infer<
  typeof createMenuProductPriceInputSchema
>;
export type SyncMenuProductPriceInput = z.infer<
  typeof syncMenuProductPriceInputSchema
>;
export type MenuProductAddonInput = z.infer<typeof menuProductAddonInputSchema>;
export type CreateMenuProductInput = z.infer<
  typeof createMenuProductInputSchema
>;
export type UpdateMenuProductInput = z.infer<
  typeof updateMenuProductInputSchema
>;
export type ReorderMenuProductsInput = z.infer<
  typeof reorderMenuProductsInputSchema
>;
