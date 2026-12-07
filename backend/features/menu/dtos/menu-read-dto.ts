import type { AVAILABILITY, BADGES } from "../../../schema/menu.ts";

export type Availability = (typeof AVAILABILITY)[number];
export type Badge = (typeof BADGES)[number];

export interface LocalizedText {
  readonly en: string;
  readonly ar: string;
}
export interface NullableLocalizedText {
  readonly en: string | null;
  readonly ar: string | null;
}

export interface MenuPriceDto {
  readonly price: number;
  readonly discount: number;
  readonly final: number;
}
export interface MenuPriceOptionDto {
  readonly id: number;
  readonly name: NullableLocalizedText | null;
  readonly pricing: MenuPriceDto;
}

export interface MenuProductAddOnDto {
  readonly id: number;
  readonly name: LocalizedText;
  readonly price: number;
  readonly isBaristaWay: boolean;
}

export interface MenuProductDto {
  readonly id: number;
  readonly categoryId: number;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly image: string;
  readonly availability: Availability;
  readonly badge: Badge | null;
  readonly pricing: readonly MenuPriceOptionDto[];
  readonly addOns: readonly MenuProductAddOnDto[];
  readonly oftenOrderedWith: readonly number[];
}

export interface MenuCategoryDto {
  readonly id: number;
  readonly name: LocalizedText;
  readonly products: readonly number[];
}

export interface MenuPairingDto {
  readonly id: number;
  readonly items: readonly number[];
  readonly pricing: MenuPriceDto;
}

export interface MenuPopupDto {
  readonly enabled: boolean;
  readonly image: string | null;
  readonly delaySeconds: number;
}

export interface MenuDto {
  readonly updatedAt: string;
  readonly currency: string;
  readonly categories: readonly MenuCategoryDto[];
  readonly products: Readonly<Record<number, MenuProductDto>>;
  readonly signatures: readonly number[];
  readonly pairings: readonly MenuPairingDto[];
  readonly popup: MenuPopupDto;
}
