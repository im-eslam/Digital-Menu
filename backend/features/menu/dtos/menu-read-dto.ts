import type { AVAILABILITY, BADGES } from "../../../schema/menu.ts";

export type Availability = (typeof AVAILABILITY)[number];
export type Badge = (typeof BADGES)[number];

export interface LocalizedText {
  en: string;
  ar: string;
}

export interface MenuPriceDto {
  id: number;
  name: LocalizedText | null;
  price: number;
  discount: number;
  final: number;
}

export interface MenuAddOnDto {
  id: number;
  name: LocalizedText;
  price: number;
}

export interface MenuProductAddOnDto {
  id: number;
  isBaristaWay: boolean;
}

export interface MenuProductDto {
  id: number;
  categoryId: number;
  name: LocalizedText;
  description: LocalizedText;
  image: string;
  availability: Availability;
  badge: Badge | null;
  isSinglePrice: boolean;
  prices: MenuPriceDto[];
  addOns: MenuProductAddOnDto[];
  oftenOrderedWith: number[];
}

export interface MenuCategoryDto {
  id: number;
  name: LocalizedText;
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

export interface MenuConfigDto {
  currency: string;
  popupEnabled: boolean;
  popupImage: string | null;
  popupDelaySeconds: number;
  updatedAt: string;
}
