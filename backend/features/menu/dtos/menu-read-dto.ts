import type { AVAILABILITY, BADGES } from "../../../schema/menu.ts";

export type Availability = (typeof AVAILABILITY)[number];
export type Badge = (typeof BADGES)[number];

export interface MenuTextDto {
  en: string;
  ar: string;
}

/** One row of `price_options`. `name` is null for a single-price product. */
export interface MenuPriceDto {
  id: number;
  name: MenuTextDto | null;
  price: number;
  discount: number;
  final: number;
}

/** One row of `menu_addons`, shared by every product that offers it. */
export interface MenuAddOnDto {
  id: number;
  name: MenuTextDto;
  price: number;
}

/** One row of `product_addons`: an add-on id plus the per-product flag. */
export interface MenuProductAddOnDto {
  id: number;
  isBaristaWay: boolean;
}

export interface MenuProductDto {
  id: number;
  categoryId: number;
  name: MenuTextDto;
  description: MenuTextDto;
  image: string;
  availability: Availability;
  badge: Badge | null;
  prices: MenuPriceDto[];
  addOns: MenuProductAddOnDto[];
  oftenOrderedWith: number[];
}

export interface MenuCategoryDto {
  id: number;
  name: MenuTextDto;
  products: number[];
}

export interface MenuPairingDto {
  id: number;
  items: number[];
  price: number;
  discount: number;
  final: number;
}

export interface MenuPopupDto {
  enabled: boolean;
  image: string | null;
  delaySeconds: number;
}

/**
 * Every cross-reference is a plain id; resolve it by indexing
 * `products[id]` or `addOns[id]`.
 */
export interface MenuDto {
  updatedAt: string;
  currency: string;
  popup: MenuPopupDto;
  categories: MenuCategoryDto[];
  products: Record<number, MenuProductDto>;
  addOns: Record<number, MenuAddOnDto>;
  signatures: number[];
  pairings: MenuPairingDto[];
}
