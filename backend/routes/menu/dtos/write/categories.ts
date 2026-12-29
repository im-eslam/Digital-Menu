import { z } from "zod";
import { MENU_CATEGORY_LIMITS } from "../../../../models/menu-categories.ts";
import {
  MAX_BULK_ITEMS,
  hasUniqueIds,
  positiveInt,
  safeString,
  uniquePositiveIds,
} from "./_helpers.ts";

const menuCategoryNameSchema = safeString(MENU_CATEGORY_LIMITS.name);

const updateMenuCategoryFields = {
  nameEn: menuCategoryNameSchema.optional(),
  nameAr: menuCategoryNameSchema.optional(),
};

const hasCategoryUpdateFields = (input: {
  nameEn?: string;
  nameAr?: string;
}): boolean => input.nameEn !== undefined || input.nameAr !== undefined;

export const createMenuCategoryInputSchema = z
  .object({
    nameEn: menuCategoryNameSchema,
    nameAr: menuCategoryNameSchema,
  })
  .strict();

export const createManyMenuCategoriesInputSchema = z
  .object({
    items: z.array(createMenuCategoryInputSchema).min(1).max(MAX_BULK_ITEMS),
  })
  .strict();

export const updateMenuCategoryInputSchema = z
  .object(updateMenuCategoryFields)
  .strict()
  .refine(hasCategoryUpdateFields);

const updateMenuCategoryItemSchema = z
  .object({
    id: positiveInt(),
    ...updateMenuCategoryFields,
  })
  .strict()
  .refine(hasCategoryUpdateFields);

export const updateManyMenuCategoriesInputSchema = z
  .object({
    items: z
      .array(updateMenuCategoryItemSchema)
      .min(1)
      .max(MAX_BULK_ITEMS)
      .refine((items) => hasUniqueIds(items.map((item) => item.id))),
  })
  .strict();

export const reorderMenuCategoriesInputSchema = z
  .object({
    ids: uniquePositiveIds(),
  })
  .strict();

export type CreateMenuCategoryInput = z.infer<
  typeof createMenuCategoryInputSchema
>;
export type CreateManyMenuCategoriesInput = z.infer<
  typeof createManyMenuCategoriesInputSchema
>;
export type UpdateMenuCategoryInput = z.infer<
  typeof updateMenuCategoryInputSchema
>;
export type UpdateManyMenuCategoriesInput = z.infer<
  typeof updateManyMenuCategoriesInputSchema
>;
export type ReorderMenuCategoriesInput = z.infer<
  typeof reorderMenuCategoriesInputSchema
>;
