import { z } from "zod";
import { MENU_CATEGORY_LIMITS } from "../../../../models/menu/categories.ts";
import { safeString, uniquePositiveIds } from "./_helpers.ts";

export const menuCategoryNameSchema = safeString(MENU_CATEGORY_LIMITS.name);

export const createMenuCategoryInputSchema = z
  .object({
    nameEn: menuCategoryNameSchema,
    nameAr: menuCategoryNameSchema,
  })
  .strict();

export const updateMenuCategoryInputSchema = z
  .object({
    nameEn: menuCategoryNameSchema.optional(),
    nameAr: menuCategoryNameSchema.optional(),
  })
  .strict()
  .refine((input) => input.nameEn !== undefined || input.nameAr !== undefined);

export const reorderMenuCategoriesInputSchema = z
  .object({
    ids: uniquePositiveIds(),
  })
  .strict();

export type CreateMenuCategoryInput = z.infer<
  typeof createMenuCategoryInputSchema
>;
export type UpdateMenuCategoryInput = z.infer<
  typeof updateMenuCategoryInputSchema
>;
export type ReorderMenuCategoriesInput = z.infer<
  typeof reorderMenuCategoriesInputSchema
>;
