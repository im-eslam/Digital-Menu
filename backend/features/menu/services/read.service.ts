import { fail, ok, type Result } from "../../../common/results.ts";
import type { MenuDto } from "../dtos/menu-read-dto.ts";
import { MenuErrors } from "../errors.ts";
import { toPriceOptionDto } from "./helpers.ts";
import {
  MenuRepository,
  type AddonRow,
  type CategoryRow,
  type ConfigRow,
  type PairingItemRow,
  type PairingRow,
  type PriceOptionRow,
  type ProductAddonRow,
  type ProductRelatedRow,
  type ProductRow,
  type SignatureRow,
} from "./repository.ts";

class MenuAssembler {
  static fillConfig(menu: MenuDto, config: ConfigRow): void {
    menu.updatedAt = config.updatedAt.toISOString();
    menu.currency = config.currency;
    menu.popup = {
      enabled: config.popupEnabled,
      image: config.popupImage,
      delaySeconds: config.popupDelaySeconds,
    };
  }

  static fillCategories(menu: MenuDto, rows: CategoryRow[]): void {
    for (const row of rows) {
      menu.categories.push({
        id: row.id,
        name: { en: row.nameEn, ar: row.nameAr },
        products: [],
      });
    }
  }

  static fillProducts(menu: MenuDto, rows: ProductRow[]): void {
    for (const row of rows) {
      menu.products[row.id] = {
        id: row.id,
        categoryId: row.categoryId,
        name: { en: row.nameEn, ar: row.nameAr },
        description: { en: row.descriptionEn, ar: row.descriptionAr },
        image: row.image,
        availability: row.availability,
        badge: row.badge,
        isSinglePrice: row.isSinglePrice,
        prices: [],
        addOns: [],
        oftenOrderedWith: [],
      };

      const category = menu.categories.find((c) => c.id === row.categoryId);
      category?.products.push(row.id);
    }
  }

  static fillPrices(menu: MenuDto, rows: PriceOptionRow[]): void {
    for (const row of rows) {
      menu.products[row.productId]?.prices.push(toPriceOptionDto(row));
    }
  }

  static fillAddOns(menu: MenuDto, rows: AddonRow[]): void {
    for (const row of rows) {
      menu.addOns[row.id] = {
        id: row.id,
        name: { en: row.nameEn, ar: row.nameAr },
        price: row.price,
      };
    }
  }

  static fillProductAddOns(menu: MenuDto, rows: ProductAddonRow[]): void {
    for (const row of rows) {
      menu.products[row.productId]?.addOns.push({
        id: row.addonId,
        isBaristaWay: row.isBaristaWay,
      });
    }
  }

  static fillProductRelated(menu: MenuDto, rows: ProductRelatedRow[]): void {
    for (const row of rows) {
      menu.products[row.productId]?.oftenOrderedWith.push(row.relatedProductId);
    }
  }

  static fillSignatures(menu: MenuDto, rows: SignatureRow[]): void {
    for (const row of rows) {
      menu.signatures.push(row.productId);
    }
  }

  static fillPairings(
    menu: MenuDto,
    pairingRows: PairingRow[],
    itemRows: PairingItemRow[]
  ): void {
    for (const row of pairingRows) {
      const items = itemRows
        .filter((item) => item.pairingId === row.id)
        .map((item) => item.productId);

      if (items.length > 0) {
        menu.pairings.push({
          id: row.id,
          items,
          price: row.price,
          discount: row.discount,
          final: row.final,
        });
      }
    }
  }
}

export class MenuReadService {
  static async getMenu(clientId: string): Promise<Result<MenuDto>> {
    const client = await MenuRepository.findClient(clientId);
    if (!client) {
      return fail(MenuErrors.ClientNotFound, `client ${clientId} not found`);
    }
    if (!client.isActive) {
      return fail(MenuErrors.ClientInactive, `client ${clientId} inactive`);
    }

    const menu: MenuDto = {
      updatedAt: "",
      currency: "",
      popup: { enabled: false, image: null, delaySeconds: 0 },
      categories: [],
      products: {},
      addOns: {},
      signatures: [],
      pairings: [],
    };

    const config = await MenuRepository.findConfig(clientId);
    if (!config) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientId}`
      );
    }
    const [
      categories,
      products,
      prices,
      addOns,
      productAddOns,
      productRelated,
      signatures,
      pairings,
      pairingItems,
    ] = await Promise.all([
      MenuRepository.listCategories(clientId),
      MenuRepository.listProducts(clientId),
      MenuRepository.listPriceOptionsForProducts(clientId),
      MenuRepository.listAddons(clientId),
      MenuRepository.listProductAddonsForClient(clientId),
      MenuRepository.listProductRelatedForClient(clientId),
      MenuRepository.listSignatures(clientId),
      MenuRepository.listPairings(clientId),
      MenuRepository.listPairingItemsForClient(clientId),
    ]);

    MenuAssembler.fillConfig(menu, config);
    MenuAssembler.fillCategories(menu, categories);
    MenuAssembler.fillProducts(menu, products);
    MenuAssembler.fillPrices(menu, prices);
    MenuAssembler.fillAddOns(menu, addOns);
    MenuAssembler.fillProductAddOns(menu, productAddOns);
    MenuAssembler.fillProductRelated(menu, productRelated);
    MenuAssembler.fillSignatures(menu, signatures);
    MenuAssembler.fillPairings(menu, pairings, pairingItems);

    return ok(menu);
  }
}
