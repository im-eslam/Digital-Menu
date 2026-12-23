import type {
  MenuAddon,
  MenuCategory,
  MenuConfig,
  MenuPairing,
  MenuPairingItem,
  MenuPopup,
  MenuProduct,
  MenuProductAddon,
  MenuProductPrice,
  MenuProductRelated,
  MenuSignature,
} from "../../../models/menu/_index.ts";
import { toMenuAddon, type MenuAddonDto } from "./addons.ts";
import { toMenuCategory, type MenuCategoryDto } from "./categories.ts";
import { toMenuPairingItem, type MenuPairingItemDto } from "./pairing-items.ts";
import { toMenuPairing, type MenuPairingDto } from "./pairings.ts";
import {
  DEFAULT_MENU_POPUP,
  toMenuPopup,
  type MenuPopupDto,
} from "./popups.ts";
import {
  toMenuProductAddon,
  type MenuProductAddonDto,
} from "./product-addons.ts";
import {
  toMenuProductPrice,
  type MenuProductPriceDto,
} from "./product-prices.ts";
import { toMenuProduct, type MenuProductDto } from "./products.ts";

export interface MenuCategoryWithProductsDto extends MenuCategoryDto {
  readonly products: readonly number[];
}

export interface MenuDto {
  readonly updatedAt: string;
  readonly currency: string;
  readonly popup: MenuPopupDto;
  readonly categories: readonly MenuCategoryWithProductsDto[];
  readonly uncategorizedProducts: readonly number[];
  readonly products: Readonly<Record<number, MenuProductDto>>;
  readonly addons: Readonly<Record<number, MenuAddonDto>>;
  readonly signatures: readonly number[];
  readonly pairings: readonly MenuPairingDto[];
}

export interface MenuAssemblyInput {
  readonly config: MenuConfig;
  readonly popup: MenuPopup | null;
  readonly categories: readonly MenuCategory[];
  readonly addons: readonly MenuAddon[];
  readonly products: readonly MenuProduct[];
  readonly prices: readonly MenuProductPrice[];
  readonly productAddons: readonly MenuProductAddon[];
  readonly productRelated: readonly MenuProductRelated[];
  readonly signatures: readonly MenuSignature[];
  readonly pairings: readonly MenuPairing[];
  readonly pairingItems: readonly MenuPairingItem[];
}

export function toMenu(input: MenuAssemblyInput): MenuDto {
  const pricesByProduct = new Map<number, MenuProductPriceDto[]>();
  for (const row of input.prices) {
    const list = pricesByProduct.get(row.productId) ?? [];
    list.push(toMenuProductPrice(row));
    pricesByProduct.set(row.productId, list);
  }

  const addonsByProduct = new Map<number, MenuProductAddonDto[]>();
  for (const row of input.productAddons) {
    const list = addonsByProduct.get(row.productId) ?? [];
    list.push(toMenuProductAddon(row));
    addonsByProduct.set(row.productId, list);
  }

  const relatedByProduct = new Map<number, number[]>();
  for (const row of input.productRelated) {
    const list = relatedByProduct.get(row.productId) ?? [];
    list.push(row.relatedProductId);
    relatedByProduct.set(row.productId, list);
  }

  const productsByCategory = new Map<number, number[]>();
  const uncategorizedProducts: number[] = [];
  const products: Record<number, MenuProductDto> = {};

  for (const row of input.products) {
    products[row.id] = toMenuProduct(row, {
      prices: pricesByProduct.get(row.id) ?? [],
      addons: addonsByProduct.get(row.id) ?? [],
      related: relatedByProduct.get(row.id) ?? [],
    });

    if (row.categoryId === null) {
      uncategorizedProducts.push(row.id);
    } else {
      const list = productsByCategory.get(row.categoryId) ?? [];
      list.push(row.id);
      productsByCategory.set(row.categoryId, list);
    }
  }

  const categories: MenuCategoryWithProductsDto[] = input.categories.map(
    (row) => ({
      ...toMenuCategory(row),
      products: productsByCategory.get(row.id) ?? [],
    })
  );

  const addons: Record<number, MenuAddonDto> = {};
  for (const row of input.addons) {
    addons[row.id] = toMenuAddon(row);
  }

  const itemsByPairing = new Map<number, MenuPairingItemDto[]>();
  for (const row of input.pairingItems) {
    const list = itemsByPairing.get(row.pairingId) ?? [];
    list.push(toMenuPairingItem(row));
    itemsByPairing.set(row.pairingId, list);
  }

  const pairings: MenuPairingDto[] = input.pairings.map((row) =>
    toMenuPairing(row, itemsByPairing.get(row.id) ?? [])
  );

  return {
    updatedAt: input.config.updatedAt.toISOString(),
    currency: input.config.currency,
    popup: input.popup ? toMenuPopup(input.popup) : DEFAULT_MENU_POPUP,
    categories,
    uncategorizedProducts,
    products,
    addons,
    signatures: input.signatures.map((row) => row.productId),
    pairings,
  };
}
