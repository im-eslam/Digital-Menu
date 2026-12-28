import type { MenuAddon } from "../../../../models/menu-addons.ts";
import type { LocalizedText } from "./_helpers.ts";

export interface MenuAddonDto {
  readonly id: number;
  readonly name: LocalizedText;
  readonly price: number;
  readonly isAvailable: boolean;
}

export function toMenuAddon(row: MenuAddon): MenuAddonDto {
  return {
    id: row.id,
    name: { en: row.nameEn, ar: row.nameAr },
    price: row.price,
    isAvailable: row.isAvailable,
  };
}
