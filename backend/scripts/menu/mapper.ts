import type { MenuAddonDto } from "../../routes/menu/dtos/read/addons.ts";
import type { MenuCategoryDto } from "../../routes/menu/dtos/read/categories.ts";
import type { MenuPairingDto } from "../../routes/menu/dtos/read/pairings.ts";
import type { MenuPopupDto } from "../../routes/menu/dtos/read/popup.ts";
import type { MenuProductDto } from "../../routes/menu/dtos/read/products.ts";
import type { MenuSignatureDto } from "../../routes/menu/dtos/read/signatures.ts";
import type { CreateMenuPairingInput } from "../../routes/menu/dtos/write/pairings.ts";
import type {
  CreateMenuProductInput,
  SyncMenuProductPriceInput,
} from "../../routes/menu/dtos/write/products.ts";
import type {
  MenuSheetData,
  SheetPairingItemRow,
  SheetProductAddonRow,
  SheetProductPriceRow,
  SheetProductRelatedRow,
} from "./sheet.ts";

export interface ExportableMenuData {
  readonly categories: readonly MenuCategoryDto[];
  readonly addons: readonly MenuAddonDto[];
  readonly products: readonly MenuProductDto[];
  readonly signatures: readonly MenuSignatureDto[];
  readonly pairings: readonly MenuPairingDto[];
  readonly popup: MenuPopupDto | null;
}

export class MenuSheetMapper {
  static toSheetData(menu: ExportableMenuData): MenuSheetData {
    const categoryNameById = new Map(
      menu.categories.map((c) => [c.id, c.name.en])
    );
    const addonNameById = new Map(menu.addons.map((a) => [a.id, a.name.en]));
    const productRefById = MenuSheetMapper.buildProductRefMap(
      menu.products,
      categoryNameById
    );
    const pairingRefById = MenuSheetMapper.buildPairingRefMap(menu.pairings);

    const productPrices: SheetProductPriceRow[] = [];
    const productAddons: SheetProductAddonRow[] = [];
    const productRelated: SheetProductRelatedRow[] = [];
    const pairingItems: SheetPairingItemRow[] = [];

    for (const p of menu.products) {
      const productRef = productRefById.get(p.id)!;

      for (const price of p.prices) {
        productPrices.push({
          rowNumber: 0,
          product: productRef,
          nameEn: price.name?.en ?? null,
          nameAr: price.name?.ar ?? null,
          price: price.price,
          discount: price.discount,
        });
      }

      for (const addon of p.addons) {
        const addonName = addonNameById.get(addon.addonId);
        if (!addonName) continue;
        productAddons.push({
          rowNumber: 0,
          product: productRef,
          addon: addonName,
          isBaristaWay: addon.isBaristaWay,
        });
      }

      for (const rel of p.related) {
        const relRef = productRefById.get(rel.relatedProductId);
        if (!relRef) continue;
        productRelated.push({
          rowNumber: 0,
          product: productRef,
          relatedProduct: relRef,
        });
      }
    }

    for (const pairing of menu.pairings) {
      const pairingRef = pairingRefById.get(pairing.id)!;
      for (const item of pairing.items) {
        const productRef = productRefById.get(item.productId);
        if (!productRef) continue;
        pairingItems.push({
          rowNumber: 0,
          pairing: pairingRef,
          product: productRef,
          quantity: item.quantity,
        });
      }
    }

    return {
      categories: menu.categories.map((c) => ({
        rowNumber: 0,
        id: c.id,
        nameEn: c.name.en,
        nameAr: c.name.ar,
      })),
      addons: menu.addons.map((a) => ({
        rowNumber: 0,
        id: a.id,
        nameEn: a.name.en,
        nameAr: a.name.ar,
        price: a.price,
        isAvailable: a.isAvailable,
      })),
      products: menu.products.map((p) => ({
        rowNumber: 0,
        id: p.id,
        category:
          p.categoryId !== null
            ? (categoryNameById.get(p.categoryId) ?? "")
            : "",
        nameEn: p.name.en,
        nameAr: p.name.ar,
        descriptionEn: p.description.en,
        descriptionAr: p.description.ar,
        isAvailable: p.isAvailable,
        badge: p.badge,
        image: p.image ?? "",
      })),
      productPrices,
      productAddons,
      productRelated,
      signatures: menu.signatures
        .map((s) => productRefById.get(s.productId))
        .filter((ref): ref is string => ref !== undefined)
        .map((product) => ({ rowNumber: 0, product })),
      pairings: menu.pairings.map((p) => ({
        rowNumber: 0,
        id: p.id,
        nameEn: p.name.en,
        nameAr: p.name.ar,
        price: p.price,
        discount: p.discount,
        isAvailable: p.isAvailable,
      })),
      pairingItems,
      popup: menu.popup
        ? {
            rowNumber: 0,
            enabled: menu.popup.enabled,
            targetUrl: menu.popup.targetUrl,
            delaySeconds: menu.popup.delaySeconds,
            image: menu.popup.image ?? "",
          }
        : null,
    };
  }

  static norm(value: string): string {
    return value.trim().toLowerCase();
  }

  static matchExistingPriceIds(
    desired: readonly {
      readonly nameEn: string | null;
      readonly nameAr: string | null;
      readonly price: number;
      readonly discount: number;
    }[],
    existing: MenuProductDto["prices"]
  ): SyncMenuProductPriceInput[] {
    const byLabel = new Map<string, number>();
    let unlabeledId: number | undefined;

    for (const row of existing) {
      if (row.name === null) {
        unlabeledId = row.id;
      } else {
        byLabel.set(
          `${MenuSheetMapper.norm(row.name.en)}::${MenuSheetMapper.norm(row.name.ar)}`,
          row.id
        );
      }
    }

    const usedIds = new Set<number>();
    return desired.map((p) => {
      let id: number | undefined;
      if (p.nameEn === null && p.nameAr === null) {
        if (unlabeledId !== undefined && !usedIds.has(unlabeledId)) {
          id = unlabeledId;
          usedIds.add(unlabeledId);
        }
      } else if (p.nameEn !== null && p.nameAr !== null) {
        const match = byLabel.get(
          `${MenuSheetMapper.norm(p.nameEn)}::${MenuSheetMapper.norm(p.nameAr)}`
        );
        if (match !== undefined && !usedIds.has(match)) {
          id = match;
          usedIds.add(match);
        }
      }
      return {
        ...(id !== undefined ? { id } : {}),
        nameEn: p.nameEn,
        nameAr: p.nameAr,
        price: p.price,
        discount: p.discount,
      };
    });
  }

  static isSameProductPass1(
    existing: MenuProductDto,
    categoryKey: string | null,
    validated: CreateMenuProductInput,
    prices: readonly SyncMenuProductPriceInput[],
    addons: readonly { addonKey: string; isBaristaWay: boolean }[],
    catKeyById: ReadonlyMap<number, string>,
    addonKeyById: ReadonlyMap<number, string>
  ): boolean {
    const existingCatKey =
      existing.categoryId !== null
        ? (catKeyById.get(existing.categoryId) ?? null)
        : null;
    if (existingCatKey !== categoryKey) return false;
    if (existing.name.en !== validated.nameEn) return false;
    if (existing.name.ar !== validated.nameAr) return false;
    if (existing.description.en !== validated.descriptionEn) return false;
    if (existing.description.ar !== validated.descriptionAr) return false;
    if (existing.isAvailable !== validated.isAvailable) return false;
    if (existing.badge !== validated.badge) return false;

    if (existing.prices.length !== prices.length) return false;
    for (let i = 0; i < prices.length; i++) {
      const a = existing.prices[i];
      const b = prices[i];
      if ((a.name?.en ?? null) !== b.nameEn) return false;
      if ((a.name?.ar ?? null) !== b.nameAr) return false;
      if (a.price !== b.price || a.discount !== b.discount) return false;
    }

    if (existing.addons.length !== addons.length) return false;
    for (let i = 0; i < addons.length; i++) {
      const a = existing.addons[i];
      const b = addons[i];
      if (addonKeyById.get(a.addonId) !== b.addonKey) return false;
      if (a.isBaristaWay !== b.isBaristaWay) return false;
    }

    return true;
  }

  static isSameRelated(
    existingRelated: MenuProductDto["related"],
    deletedProductIds: ReadonlySet<number>,
    desiredRelatedKeys: readonly string[],
    productKeyById: ReadonlyMap<number, string>
  ): boolean {
    const remaining = existingRelated
      .map((r) => r.relatedProductId)
      .filter((id) => !deletedProductIds.has(id))
      .map((id) => productKeyById.get(id));

    if (remaining.length !== desiredRelatedKeys.length) return false;
    return desiredRelatedKeys.every((k, i) => remaining[i] === k);
  }

  static isSamePairing(
    existing: MenuPairingDto,
    validated: CreateMenuPairingInput,
    resolvedItems: readonly { productKey: string; quantity: number }[],
    productKeyById: ReadonlyMap<number, string>
  ): boolean {
    if (existing.name.en !== validated.nameEn) return false;
    if (existing.name.ar !== validated.nameAr) return false;
    if (existing.price !== validated.price) return false;
    if (existing.discount !== validated.discount) return false;
    if (existing.isAvailable !== validated.isAvailable) return false;

    if (existing.items.length !== resolvedItems.length) return false;
    for (let i = 0; i < resolvedItems.length; i++) {
      const a = existing.items[i];
      const b = resolvedItems[i];
      if (productKeyById.get(a.productId) !== b.productKey) return false;
      if (a.quantity !== b.quantity) return false;
    }
    return true;
  }

  private static buildProductRefMap(
    products: readonly MenuProductDto[],
    categoryNameById: ReadonlyMap<number, string>
  ): Map<number, string> {
    const nameCounts = new Map<string, number>();
    const catNameCounts = new Map<string, number>();

    for (const p of products) {
      const nameKey = MenuSheetMapper.norm(p.name.en);
      nameCounts.set(nameKey, (nameCounts.get(nameKey) ?? 0) + 1);

      const catName =
        p.categoryId !== null ? (categoryNameById.get(p.categoryId) ?? "") : "";
      const catKey = `${MenuSheetMapper.norm(catName)}::${nameKey}`;
      catNameCounts.set(catKey, (catNameCounts.get(catKey) ?? 0) + 1);
    }

    const refs = new Map<number, string>();
    for (const p of products) {
      const nameKey = MenuSheetMapper.norm(p.name.en);
      if ((nameCounts.get(nameKey) ?? 0) === 1) {
        refs.set(p.id, p.name.en);
        continue;
      }

      const catName =
        p.categoryId !== null ? (categoryNameById.get(p.categoryId) ?? "") : "";
      const catKey = `${MenuSheetMapper.norm(catName)}::${nameKey}`;
      if (catName.length > 0 && (catNameCounts.get(catKey) ?? 0) === 1) {
        refs.set(p.id, `${catName} / ${p.name.en}`);
      } else {
        refs.set(p.id, `#${p.id}`);
      }
    }
    return refs;
  }

  private static buildPairingRefMap(
    pairings: readonly MenuPairingDto[]
  ): Map<number, string> {
    const nameCounts = new Map<string, number>();
    for (const p of pairings) {
      const key = MenuSheetMapper.norm(p.name.en);
      nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
    }

    const refs = new Map<number, string>();
    for (const p of pairings) {
      const key = MenuSheetMapper.norm(p.name.en);
      refs.set(p.id, (nameCounts.get(key) ?? 0) === 1 ? p.name.en : `#${p.id}`);
    }
    return refs;
  }
}
