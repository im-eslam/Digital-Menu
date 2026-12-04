import type {
  AVAILABILITY,
  BADGES,
  PRICING_TYPE,
} from "../../../data/schema/menu.ts";

export type Availability = (typeof AVAILABILITY)[number];
export type Badge = (typeof BADGES)[number];
export type PricingType = (typeof PRICING_TYPE)[number];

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

export interface MenuProductSummaryDto {
  readonly id: number;
  readonly name: LocalizedText;
  readonly image: string;
  readonly availability: Availability;
  readonly badge: Badge | null;
  readonly pricingType: PricingType;
  readonly pricing: readonly MenuPriceOptionDto[];
}

export interface MenuProductDto extends MenuProductSummaryDto {
  readonly description: LocalizedText;
  readonly addOns: readonly MenuProductAddOnDto[];
  readonly oftenOrderedWith: readonly MenuProductSummaryDto[];
}

export interface MenuCategoryDto {
  readonly id: number;
  readonly name: LocalizedText;
  readonly products: readonly MenuProductDto[];
}

export interface MenuPairingDto {
  readonly id: number;
  readonly items: readonly MenuProductSummaryDto[];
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
  readonly signatures: readonly MenuProductSummaryDto[];
  readonly pairings: readonly MenuPairingDto[];
  readonly popup: MenuPopupDto;
}
