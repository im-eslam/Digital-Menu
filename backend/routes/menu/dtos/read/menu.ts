import type { MenuAddon } from "../../../../models/menu-addons.ts";
import type { MenuCategory } from "../../../../models/menu-categories.ts";
import type { MenuConfig } from "../../../../models/menu-config.ts";
import type { MenuPairingItem } from "../../../../models/menu-pairing-items.ts";
import type { MenuPairing } from "../../../../models/menu-pairings.ts";
import type { MenuPopup } from "../../../../models/menu-popups.ts";
import type { MenuProductAddon } from "../../../../models/menu-product-addons.ts";
import type { MenuProductPrice } from "../../../../models/menu-product-prices.ts";
import type { MenuProductRelated } from "../../../../models/menu-product-related.ts";
import type { MenuProduct } from "../../../../models/menu-products.ts";
import type { MenuSignature } from "../../../../models/menu-signatures.ts";
import { toMenuAddon, type MenuAddonDto } from "./addons.ts";
import { toMenuCategory, type MenuCategoryDto } from "./categories.ts";
import { toMenuConfig, type MenuConfigDto } from "./config.ts";
import {
  toMenuPairing,
  toMenuPairingItem,
  type MenuPairingDto,
} from "./pairings.ts";
import { toMenuPopup, type MenuPopupDto } from "./popup.ts";
import {
  toMenuProduct,
  toMenuProductAddon,
  toMenuProductPrice,
  toMenuProductRelated,
  type MenuProductDto,
} from "./products.ts";
import { toMenuSignature, type MenuSignatureDto } from "./signatures.ts";

export interface MenuDto {
  readonly config: MenuConfigDto;
  readonly popup: MenuPopupDto | null;
  readonly addons: readonly MenuAddonDto[];
  readonly categories: readonly MenuCategoryDto[];
  readonly products: readonly MenuProductDto[];
  readonly signatures: readonly MenuSignatureDto[];
  readonly pairings: readonly MenuPairingDto[];
}

function groupBy<Row, Item>(
  rows: readonly Row[],
  getKey: (row: Row) => number,
  map: (row: Row) => Item
): Map<number, Item[]> {
  const groups = new Map<number, Item[]>();
  for (const row of rows) {
    const key = getKey(row);
    const list = groups.get(key);
    if (list) {
      list.push(map(row));
    } else {
      groups.set(key, [map(row)]);
    }
  }
  return groups;
}

export function toMenu(rows: {
  readonly config: MenuConfig;
  readonly popup: MenuPopup | null;
  readonly addons: readonly MenuAddon[];
  readonly categories: readonly MenuCategory[];
  readonly products: readonly MenuProduct[];
  readonly prices: readonly MenuProductPrice[];
  readonly productAddons: readonly MenuProductAddon[];
  readonly productRelated: readonly MenuProductRelated[];
  readonly signatures: readonly MenuSignature[];
  readonly pairings: readonly MenuPairing[];
  readonly pairingItems: readonly MenuPairingItem[];
}): MenuDto {
  const pricesByProduct = groupBy(
    rows.prices,
    (row) => row.productId,
    toMenuProductPrice
  );
  const addonsByProduct = groupBy(
    rows.productAddons,
    (row) => row.productId,
    toMenuProductAddon
  );
  const relatedByProduct = groupBy(
    rows.productRelated,
    (row) => row.productId,
    toMenuProductRelated
  );
  const itemsByPairing = groupBy(
    rows.pairingItems,
    (row) => row.pairingId,
    toMenuPairingItem
  );

  return {
    config: toMenuConfig(rows.config),
    popup: rows.popup?.enabled ? toMenuPopup(rows.popup) : null,
    addons: rows.addons.map(toMenuAddon),
    categories: rows.categories.map(toMenuCategory),
    products: rows.products.map((row) =>
      toMenuProduct(row, {
        prices: pricesByProduct.get(row.id) ?? [],
        addons: addonsByProduct.get(row.id) ?? [],
        related: relatedByProduct.get(row.id) ?? [],
      })
    ),
    signatures: rows.signatures.map(toMenuSignature),
    pairings: rows.pairings.map((row) =>
      toMenuPairing(row, itemsByPairing.get(row.id) ?? [])
    ),
  };
}
