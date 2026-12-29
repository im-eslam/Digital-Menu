import type { MenuPairingItem } from "../../../../models/menu-pairing-items.ts";
import type { MenuPairing } from "../../../../models/menu-pairings.ts";
import type { LocalizedText } from "./_helpers.ts";

export interface MenuPairingItemDto {
  readonly id: number;
  readonly productId: number;
  readonly quantity: number;
  readonly sortOrder: number;
}

export interface MenuPairingDto {
  readonly id: number;
  readonly name: LocalizedText;
  readonly items: readonly MenuPairingItemDto[];
  readonly price: number;
  readonly discount: number;
  readonly final: number;
  readonly isAvailable: boolean;
  readonly sortOrder: number;
}

export function toMenuPairingItem(row: MenuPairingItem): MenuPairingItemDto {
  return {
    id: row.id,
    productId: row.productId,
    quantity: row.quantity,
    sortOrder: row.sortOrder,
  };
}

export function toMenuPairing(
  row: MenuPairing,
  items: readonly MenuPairingItemDto[] = []
): MenuPairingDto {
  return {
    id: row.id,
    name: { en: row.nameEn, ar: row.nameAr },
    items,
    price: row.price,
    discount: row.discount,
    final: row.final,
    isAvailable: row.isAvailable,
    sortOrder: row.sortOrder,
  };
}
