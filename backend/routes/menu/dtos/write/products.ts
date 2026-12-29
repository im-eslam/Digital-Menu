import { z } from "zod";
import { MENU_PRODUCT_PRICE_LIMITS } from "../../../../models/menu-product-prices.ts";
import {
  BADGES,
  MENU_PRODUCT_LIMITS,
} from "../../../../models/menu-products.ts";
import {
  MAX_BULK_ITEMS,
  hasUniqueIds,
  nonNegativeInt,
  nullableSafeString,
  numericParam,
  positiveInt,
  safeString,
  uniquePositiveIds,
} from "./_lib.ts";

const menuProductNameSchema = safeString(MENU_PRODUCT_LIMITS.name);
const menuProductDescriptionSchema = safeString(
  MENU_PRODUCT_LIMITS.description
);
const menuProductBadgeSchema = z.enum(BADGES).nullable();
const menuProductPriceNameSchema = nullableSafeString(
  MENU_PRODUCT_PRICE_LIMITS.name.max
);

// ─── Prices ──────────────────────────────────────────────────────────────────

function hasValidPriceLabeling(
  prices: readonly { nameEn: string | null; nameAr: string | null }[]
): boolean {
  const unlabeledCount = prices.filter(
    (price) => price.nameEn === null || price.nameAr === null
  ).length;
  if (unlabeledCount > 0) {
    return (
      unlabeledCount === 1 &&
      prices.length === 1 &&
      prices[0].nameEn === null &&
      prices[0].nameAr === null
    );
  }

  const seenEn = new Set<string>();
  const seenAr = new Set<string>();
  for (const price of prices) {
    if (price.nameEn === null || price.nameAr === null) {
      return false;
    }
    const keyEn = price.nameEn.trim().toLowerCase();
    const keyAr = price.nameAr.trim().toLowerCase();
    if (seenEn.has(keyEn) || seenAr.has(keyAr)) {
      return false;
    }
    seenEn.add(keyEn);
    seenAr.add(keyAr);
  }
  return true;
}

const baseProductPriceShape = {
  nameEn: menuProductPriceNameSchema.optional().default(null),
  nameAr: menuProductPriceNameSchema.optional().default(null),
  price: nonNegativeInt(),
  discount: nonNegativeInt().optional().default(0),
};

const createMenuProductPriceInputSchema = z
  .object(baseProductPriceShape)
  .strict()
  .refine((input) => (input.nameEn === null) === (input.nameAr === null), {
    path: ["nameEn"],
  })
  .refine((input) => input.discount <= input.price, {
    path: ["discount"],
  });

const syncMenuProductPriceInputSchema = z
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
  .max(MAX_BULK_ITEMS)
  .refine(hasValidPriceLabeling);

const syncPricesListSchema = z
  .array(syncMenuProductPriceInputSchema)
  .min(1)
  .max(MAX_BULK_ITEMS)
  .refine(hasValidPriceLabeling)
  .refine((prices) =>
    hasUniqueIds(
      prices
        .map((price) => price.id)
        .filter((id): id is number => id !== undefined)
    )
  );

// ─── Add-ons & Related ───────────────────────────────────────────────────────

const menuProductAddonInputSchema = z
  .object({
    addonId: positiveInt(),
    isBaristaWay: z.boolean().optional().default(false),
  })
  .strict();

const productAddonsListSchema = z
  .array(menuProductAddonInputSchema)
  .max(MAX_BULK_ITEMS)
  .refine((addons) => hasUniqueIds(addons.map((addon) => addon.addonId)));

const productRelatedListSchema = z
  .array(positiveInt())
  .max(MAX_BULK_ITEMS)
  .refine(hasUniqueIds);

// ─── Product Endpoints ───────────────────────────────────────────────────────

const categoryIdQuerySchema = z.union([
  z.literal("null").transform(() => null),
  numericParam(),
]);

export const listMenuProductsQuerySchema = z
  .object({
    categoryId: categoryIdQuerySchema.optional(),
  })
  .strict();

export const createMenuProductInputSchema = z
  .object({
    categoryId: positiveInt().nullable().optional().default(null),
    nameEn: menuProductNameSchema,
    nameAr: menuProductNameSchema,
    descriptionEn: menuProductDescriptionSchema.optional().default(""),
    descriptionAr: menuProductDescriptionSchema.optional().default(""),
    isAvailable: z.boolean().optional().default(true),
    badge: menuProductBadgeSchema.optional().default(null),
    prices: createPricesListSchema,
    addons: productAddonsListSchema.optional().default([]),
    related: productRelatedListSchema.optional().default([]),
  })
  .strict();

export const createManyMenuProductsInputSchema = z
  .object({
    items: z.array(createMenuProductInputSchema).min(1).max(MAX_BULK_ITEMS),
  })
  .strict();

const updateProductFieldsShape = {
  categoryId: positiveInt().nullable().optional(),
  nameEn: menuProductNameSchema.optional(),
  nameAr: menuProductNameSchema.optional(),
  descriptionEn: menuProductDescriptionSchema.optional(),
  descriptionAr: menuProductDescriptionSchema.optional(),
  isAvailable: z.boolean().optional(),
  badge: menuProductBadgeSchema.optional(),
  prices: syncPricesListSchema.optional(),
  addons: productAddonsListSchema.optional(),
  related: productRelatedListSchema.optional(),
};

function hasProductUpdateField(input: {
  categoryId?: unknown;
  nameEn?: unknown;
  nameAr?: unknown;
  descriptionEn?: unknown;
  descriptionAr?: unknown;
  isAvailable?: unknown;
  badge?: unknown;
  prices?: unknown;
  addons?: unknown;
  related?: unknown;
}): boolean {
  return (
    input.categoryId !== undefined ||
    input.nameEn !== undefined ||
    input.nameAr !== undefined ||
    input.descriptionEn !== undefined ||
    input.descriptionAr !== undefined ||
    input.isAvailable !== undefined ||
    input.badge !== undefined ||
    input.prices !== undefined ||
    input.addons !== undefined ||
    input.related !== undefined
  );
}

export const updateMenuProductInputSchema = z
  .object(updateProductFieldsShape)
  .strict()
  .refine(hasProductUpdateField);

const updateMenuProductItemSchema = z
  .object({
    id: positiveInt(),
    ...updateProductFieldsShape,
  })
  .strict()
  .refine(hasProductUpdateField);

export const updateManyMenuProductsInputSchema = z
  .object({
    items: z
      .array(updateMenuProductItemSchema)
      .min(1)
      .max(MAX_BULK_ITEMS)
      .refine((items) => hasUniqueIds(items.map((item) => item.id))),
  })
  .strict();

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
export type CreateManyMenuProductsInput = z.infer<
  typeof createManyMenuProductsInputSchema
>;
export type UpdateMenuProductInput = z.infer<
  typeof updateMenuProductInputSchema
>;
export type UpdateMenuProductItemInput = z.infer<
  typeof updateMenuProductItemSchema
>;
export type UpdateManyMenuProductsInput = z.infer<
  typeof updateManyMenuProductsInputSchema
>;
export type ReorderMenuProductsInput = z.infer<
  typeof reorderMenuProductsInputSchema
>;
