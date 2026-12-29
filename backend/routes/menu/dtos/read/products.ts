import type { MenuProductAddon } from "../../../../models/menu-product-addons.ts";
import type { MenuProductPrice } from "../../../../models/menu-product-prices.ts";
import type { MenuProductRelated } from "../../../../models/menu-product-related.ts";
import type { Badge, MenuProduct } from "../../../../models/menu-products.ts";
import type { LocalizedText } from "./_helpers.ts";

export interface MenuProductPriceDto {
  readonly id: number;
  readonly name: LocalizedText | null;
  readonly price: number;
  readonly discount: number;
  readonly final: number;
  readonly sortOrder: number;
}

export interface MenuProductAddonDto {
  readonly id: number;
  readonly addonId: number;
  readonly isBaristaWay: boolean;
  readonly sortOrder: number;
}

export interface MenuProductRelatedDto {
  readonly id: number;
  readonly relatedProductId: number;
  readonly sortOrder: number;
}

export interface MenuProductDto {
  readonly id: number;
  readonly categoryId: number | null;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly image: string | null;
  readonly isAvailable: boolean;
  readonly badge: Badge | null;
  readonly sortOrder: number;
  readonly prices: readonly MenuProductPriceDto[];
  readonly addons: readonly MenuProductAddonDto[];
  readonly related: readonly MenuProductRelatedDto[];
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
    sortOrder: row.sortOrder,
  };
}

export function toMenuProductAddon(row: MenuProductAddon): MenuProductAddonDto {
  return {
    id: row.id,
    addonId: row.addonId,
    isBaristaWay: row.isBaristaWay,
    sortOrder: row.sortOrder,
  };
}

export function toMenuProductRelated(
  row: MenuProductRelated
): MenuProductRelatedDto {
  return {
    id: row.id,
    relatedProductId: row.relatedProductId,
    sortOrder: row.sortOrder,
  };
}

export function toMenuProduct(
  row: MenuProduct,
  relations: {
    prices?: readonly MenuProductPriceDto[];
    addons?: readonly MenuProductAddonDto[];
    related?: readonly MenuProductRelatedDto[];
  } = {}
): MenuProductDto {
  return {
    id: row.id,
    categoryId: row.categoryId,
    name: { en: row.nameEn, ar: row.nameAr },
    description: { en: row.descriptionEn, ar: row.descriptionAr },
    image: row.image,
    isAvailable: row.isAvailable,
    badge: row.badge,
    sortOrder: row.sortOrder,
    prices: relations.prices ?? [],
    addons: relations.addons ?? [],
    related: relations.related ?? [],
  };
}
