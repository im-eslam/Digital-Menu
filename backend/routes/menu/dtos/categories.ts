import { z } from "zod";
import {
  MENU_CATEGORY_LIMITS,
  type MenuCategory,
} from "../../../models/menu/categories.ts";
import { safeString, uniquePositiveIds } from "./_helpers.ts";
import type { LocalizedText } from "./shared.ts";

export interface MenuCategoryDto {
  readonly id: number;
  readonly name: LocalizedText;
}

export function toMenuCategory(row: MenuCategory): MenuCategoryDto {
  return {
    id: row.id,
    name: { en: row.nameEn, ar: row.nameAr },
  };
}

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
