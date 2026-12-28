import type { MenuCategory } from "../../../../models/menu-categories.ts";
import type { LocalizedText } from "./_helpers.ts";

export interface MenuCategoryDto {
  readonly id: number;
  readonly name: LocalizedText;
  readonly sortOrder: number;
}

export function toMenuCategory(row: MenuCategory): MenuCategoryDto {
  return {
    id: row.id,
    name: { en: row.nameEn, ar: row.nameAr },
    sortOrder: row.sortOrder,
  };
}
