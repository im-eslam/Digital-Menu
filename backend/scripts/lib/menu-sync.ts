import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Result } from "../../common/returns.ts";
import { Outcome } from "../../common/returns.ts";
import type { MenuAddonDto } from "../../routes/menu/dtos/read/addons.ts";
import type { MenuCategoryDto } from "../../routes/menu/dtos/read/categories.ts";
import type { MenuPairingDto } from "../../routes/menu/dtos/read/pairings.ts";
import type { MenuPopupDto } from "../../routes/menu/dtos/read/popup.ts";
import type { MenuProductDto } from "../../routes/menu/dtos/read/products.ts";
import type { MenuSignatureDto } from "../../routes/menu/dtos/read/signatures.ts";
import {
  MAX_BULK_ITEMS,
  MAX_IMAGE_UPLOAD_BYTES,
  imageUploadInputSchema,
} from "../../routes/menu/dtos/write/_lib.ts";
import {
  createMenuAddonInputSchema,
  type CreateMenuAddonInput,
  type UpdateMenuAddonInput,
} from "../../routes/menu/dtos/write/addons.ts";
import {
  createMenuCategoryInputSchema,
  type CreateMenuCategoryInput,
  type UpdateMenuCategoryInput,
} from "../../routes/menu/dtos/write/categories.ts";
import {
  createMenuPairingInputSchema,
  type CreateMenuPairingInput,
  type UpdateMenuPairingItemInput,
} from "../../routes/menu/dtos/write/pairings.ts";
import {
  updateMenuPopupInputSchema,
  type UpdateMenuPopupInput,
} from "../../routes/menu/dtos/write/popup.ts";
import {
  createMenuProductInputSchema,
  type CreateMenuProductInput,
  type MenuProductAddonInput,
  type SyncMenuProductPriceInput,
  type UpdateMenuProductItemInput,
} from "../../routes/menu/dtos/write/products.ts";
import { MenuAddonService } from "../../routes/menu/services/addons.ts";
import { MenuCategoryService } from "../../routes/menu/services/categories.ts";
import { MenuPairingService } from "../../routes/menu/services/pairings.ts";
import { MenuPopupService } from "../../routes/menu/services/popup.ts";
import { MenuProductService } from "../../routes/menu/services/products.ts";
import { MenuSignatureService } from "../../routes/menu/services/signatures.ts";
import type {
  ExportableMenuData,
  ParsedMenuSheet,
  SheetAddonRow,
  SheetCategoryRow,
  SheetPairingRow,
  SheetPopupRow,
  SheetProductPrice,
  SheetProductRow,
} from "./menu-sheet.ts";

type ImageAction =
  | { readonly kind: "keep" }
  | { readonly kind: "delete" }
  | { readonly kind: "upload"; readonly file: File; readonly filePath: string };

interface PlannedCategory {
  readonly key: string;
  readonly existingId?: number;
  readonly input: CreateMenuCategoryInput;
  readonly changed: boolean;
}

interface PlannedAddon {
  readonly key: string;
  readonly existingId?: number;
  readonly input: CreateMenuAddonInput;
  readonly changed: boolean;
}

interface PlannedProduct {
  readonly key: string;
  readonly existingId?: number;
  readonly categoryKey: string | null;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly descriptionEn: string;
  readonly descriptionAr: string;
  readonly isAvailable: boolean;
  readonly badge: CreateMenuProductInput["badge"];
  readonly prices: readonly SyncMenuProductPriceInput[];
  readonly addons: readonly {
    readonly addonKey: string;
    readonly isBaristaWay: boolean;
  }[];
  readonly relatedKeys: readonly string[];
  readonly imageAction: ImageAction;
  readonly pass1Changed: boolean;
  readonly relatedChanged: boolean;
}

interface PlannedPairing {
  readonly key: string;
  readonly existingId?: number;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly price: number;
  readonly discount: number;
  readonly isAvailable: boolean;
  readonly items: readonly {
    readonly productKey: string;
    readonly quantity: number;
  }[];
  readonly changed: boolean;
}

type PlannedPopup =
  | { readonly kind: "noop" }
  | { readonly kind: "delete" }
  | {
      readonly kind: "upsert";
      readonly input: UpdateMenuPopupInput;
      readonly fieldsChanged: boolean;
      readonly imageAction: ImageAction;
    };

export interface MenuSyncSummary {
  readonly categories: {
    readonly created: number;
    readonly updated: number;
    readonly deleted: number;
    readonly reordered: boolean;
  };
  readonly addons: {
    readonly created: number;
    readonly updated: number;
    readonly deleted: number;
  };
  readonly products: {
    readonly created: number;
    readonly updated: number;
    readonly deleted: number;
    readonly reorderedCategories: number;
    readonly imagesUploaded: number;
    readonly imagesDeleted: number;
  };
  readonly signatures: {
    readonly added: number;
    readonly removed: number;
    readonly reordered: boolean;
  };
  readonly pairings: {
    readonly created: number;
    readonly updated: number;
    readonly deleted: number;
    readonly reordered: boolean;
  };
  readonly popup: "unchanged" | "updated" | "deleted";
  readonly totalDeletions: number;
  readonly hasChanges: boolean;
}

export interface MenuSyncPlan {
  readonly current: ExportableMenuData;
  readonly categories: readonly PlannedCategory[];
  readonly deletedCategoryIds: readonly number[];
  readonly categoriesReordered: boolean;
  readonly addons: readonly PlannedAddon[];
  readonly deletedAddonIds: readonly number[];
  readonly products: readonly PlannedProduct[];
  readonly deletedProductIds: readonly number[];
  readonly productReorderCategoryKeys: readonly (string | null)[];
  readonly signatureProductKeys: readonly string[];
  readonly signaturesChanged: boolean;
  readonly pairings: readonly PlannedPairing[];
  readonly deletedPairingIds: readonly number[];
  readonly pairingsReordered: boolean;
  readonly popup: PlannedPopup;
  readonly summary: MenuSyncSummary;
}

const EXT_TO_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
};

export class MenuSync {
  static async loadCurrentMenu(configId: number): Promise<ExportableMenuData> {
    const [categories, addons, products, signatures, pairings, popup] =
      await Promise.all([
        MenuCategoryService.list(configId),
        MenuAddonService.list(configId),
        MenuProductService.list(configId, {}),
        MenuSignatureService.list(configId),
        MenuPairingService.list(configId),
        MenuPopupService.get(configId),
      ]);

    return {
      categories: MenuSync.unwrap(categories, "load categories"),
      addons: MenuSync.unwrap(addons, "load addons"),
      products: MenuSync.unwrap(products, "load products"),
      signatures: MenuSync.unwrap(signatures, "load signatures"),
      pairings: MenuSync.unwrap(pairings, "load pairings"),
      popup: MenuSync.unwrap(popup, "load popup"),
    };
  }

  static async buildPlan(
    configId: number,
    sheet: ParsedMenuSheet,
    sheetDir: string
  ): Promise<Outcome<MenuSyncPlan, "invalid_sheet">> {
    const current = await MenuSync.loadCurrentMenu(configId);
    const issues: string[] = [];

    const catPlan = MenuSync.planCategories(
      sheet.categories,
      current.categories,
      issues
    );
    const addonPlan = MenuSync.planAddons(sheet.addons, current.addons, issues);
    const productPlan = await MenuSync.planProducts(
      sheet.products,
      current.products,
      catPlan,
      addonPlan,
      sheetDir,
      issues
    );
    const sigPlan = MenuSync.planSignatures(
      sheet.signatures,
      current.signatures,
      productPlan,
      issues
    );
    const pairingPlan = MenuSync.planPairings(
      sheet.pairings,
      current.pairings,
      productPlan,
      issues
    );
    const popupPlan = await MenuSync.planPopup(
      sheet.popup,
      current.popup,
      sheetDir,
      issues
    );

    if (issues.length > 0) {
      return Outcome.fail("invalid_sheet", issues.join("\n"));
    }

    const categoriesCreated = catPlan.items.filter(
      (c) => c.existingId === undefined
    ).length;
    const categoriesUpdated = catPlan.items.filter(
      (c) => c.existingId !== undefined && c.changed
    ).length;

    const addonsCreated = addonPlan.items.filter(
      (a) => a.existingId === undefined
    ).length;
    const addonsUpdated = addonPlan.items.filter(
      (a) => a.existingId !== undefined && a.changed
    ).length;

    const productsCreated = productPlan.items.filter(
      (p) => p.existingId === undefined
    ).length;
    const productsUpdated = productPlan.items.filter(
      (p) => p.existingId !== undefined && (p.pass1Changed || p.relatedChanged)
    ).length;
    const productImagesUploaded = productPlan.items.filter(
      (p) => p.imageAction.kind === "upload"
    ).length;
    const productImagesDeleted = productPlan.items.filter(
      (p) => p.imageAction.kind === "delete"
    ).length;

    const pairingsCreated = pairingPlan.items.filter(
      (p) => p.existingId === undefined
    ).length;
    const pairingsUpdated = pairingPlan.items.filter(
      (p) => p.existingId !== undefined && p.changed
    ).length;

    const popupState: MenuSyncSummary["popup"] =
      popupPlan.kind === "noop"
        ? "unchanged"
        : popupPlan.kind === "delete"
          ? "deleted"
          : popupPlan.fieldsChanged || popupPlan.imageAction.kind !== "keep"
            ? "updated"
            : "unchanged";

    const popupImageDeleted =
      (popupPlan.kind === "delete" && current.popup?.image !== null) ||
      (popupPlan.kind === "upsert" && popupPlan.imageAction.kind === "delete")
        ? 1
        : 0;

    const totalDeletions =
      catPlan.deletedIds.length +
      addonPlan.deletedIds.length +
      productPlan.deletedIds.length +
      productImagesDeleted +
      sigPlan.removed +
      pairingPlan.deletedIds.length +
      (popupPlan.kind === "delete" ? 1 : 0) +
      popupImageDeleted;

    const hasChanges =
      categoriesCreated > 0 ||
      categoriesUpdated > 0 ||
      catPlan.deletedIds.length > 0 ||
      catPlan.reordered ||
      addonsCreated > 0 ||
      addonsUpdated > 0 ||
      addonPlan.deletedIds.length > 0 ||
      productsCreated > 0 ||
      productsUpdated > 0 ||
      productPlan.deletedIds.length > 0 ||
      productPlan.reorderCategoryKeys.length > 0 ||
      productImagesUploaded > 0 ||
      productImagesDeleted > 0 ||
      sigPlan.changed ||
      pairingsCreated > 0 ||
      pairingsUpdated > 0 ||
      pairingPlan.deletedIds.length > 0 ||
      pairingPlan.reordered ||
      popupState !== "unchanged";

    const summary: MenuSyncSummary = {
      categories: {
        created: categoriesCreated,
        updated: categoriesUpdated,
        deleted: catPlan.deletedIds.length,
        reordered: catPlan.reordered,
      },
      addons: {
        created: addonsCreated,
        updated: addonsUpdated,
        deleted: addonPlan.deletedIds.length,
      },
      products: {
        created: productsCreated,
        updated: productsUpdated,
        deleted: productPlan.deletedIds.length,
        reorderedCategories: productPlan.reorderCategoryKeys.length,
        imagesUploaded: productImagesUploaded,
        imagesDeleted: productImagesDeleted,
      },
      signatures: {
        added: sigPlan.added,
        removed: sigPlan.removed,
        reordered: sigPlan.reordered,
      },
      pairings: {
        created: pairingsCreated,
        updated: pairingsUpdated,
        deleted: pairingPlan.deletedIds.length,
        reordered: pairingPlan.reordered,
      },
      popup: popupState,
      totalDeletions,
      hasChanges,
    };

    return Outcome.ok({
      current,
      categories: catPlan.items,
      deletedCategoryIds: catPlan.deletedIds,
      categoriesReordered: catPlan.reordered,
      addons: addonPlan.items,
      deletedAddonIds: addonPlan.deletedIds,
      products: productPlan.items,
      deletedProductIds: productPlan.deletedIds,
      productReorderCategoryKeys: productPlan.reorderCategoryKeys,
      signatureProductKeys: sigPlan.productKeys,
      signaturesChanged: sigPlan.changed,
      pairings: pairingPlan.items,
      deletedPairingIds: pairingPlan.deletedIds,
      pairingsReordered: pairingPlan.reordered,
      popup: popupPlan,
      summary,
    });
  }

  static async executePlan(
    configId: number,
    clientId: string,
    plan: MenuSyncPlan
  ): Promise<void> {
    if (!plan.summary.hasChanges) return;

    // Step 1: Delete removed rows in leaf-to-parent order to avoid FK / unique collisions
    for (const batch of MenuSync.chunk(
      plan.deletedPairingIds,
      MAX_BULK_ITEMS
    )) {
      MenuSync.unwrap(
        await MenuPairingService.deleteMany(configId, batch),
        "delete removed pairings"
      );
    }
    for (const batch of MenuSync.chunk(
      plan.deletedProductIds,
      MAX_BULK_ITEMS
    )) {
      MenuSync.unwrap(
        await MenuProductService.deleteMany(configId, batch),
        "delete removed products"
      );
    }
    for (const batch of MenuSync.chunk(plan.deletedAddonIds, MAX_BULK_ITEMS)) {
      MenuSync.unwrap(
        await MenuAddonService.deleteMany(configId, batch),
        "delete removed addons"
      );
    }
    for (const batch of MenuSync.chunk(
      plan.deletedCategoryIds,
      MAX_BULK_ITEMS
    )) {
      MenuSync.unwrap(
        await MenuCategoryService.deleteMany(configId, batch),
        "delete removed categories"
      );
    }

    // Step 2: Sync categories (update -> create -> reorder)
    const categoryIdByKey = new Map<string, number>();
    const catUpdates: ({ id: number } & UpdateMenuCategoryInput)[] = [];
    const catCreates: PlannedCategory[] = [];
    for (const c of plan.categories) {
      if (c.existingId !== undefined) {
        categoryIdByKey.set(c.key, c.existingId);
        if (c.changed) {
          catUpdates.push({ id: c.existingId, ...c.input });
        }
      } else {
        catCreates.push(c);
      }
    }
    for (const batch of MenuSync.chunk(catUpdates, MAX_BULK_ITEMS)) {
      MenuSync.unwrap(
        await MenuCategoryService.updateMany(configId, { items: batch }),
        "update categories"
      );
    }
    for (const batch of MenuSync.chunk(catCreates, MAX_BULK_ITEMS)) {
      const created = MenuSync.unwrap(
        await MenuCategoryService.createMany(configId, {
          items: batch.map((c) => c.input),
        }),
        "create categories"
      );
      created.forEach((row, i) => categoryIdByKey.set(batch[i].key, row.id));
    }
    if (plan.categoriesReordered && plan.categories.length > 0) {
      MenuSync.unwrap(
        await MenuCategoryService.reorder(configId, {
          ids: plan.categories.map((c) => categoryIdByKey.get(c.key)!),
        }),
        "reorder categories"
      );
    }

    // Step 3: Sync addons (update -> create)
    const addonIdByKey = new Map<string, number>();
    const addonUpdates: ({ id: number } & UpdateMenuAddonInput)[] = [];
    const addonCreates: PlannedAddon[] = [];
    for (const a of plan.addons) {
      if (a.existingId !== undefined) {
        addonIdByKey.set(a.key, a.existingId);
        if (a.changed) {
          addonUpdates.push({ id: a.existingId, ...a.input });
        }
      } else {
        addonCreates.push(a);
      }
    }
    for (const batch of MenuSync.chunk(addonUpdates, MAX_BULK_ITEMS)) {
      MenuSync.unwrap(
        await MenuAddonService.updateMany(configId, { items: batch }),
        "update addons"
      );
    }
    for (const batch of MenuSync.chunk(addonCreates, MAX_BULK_ITEMS)) {
      const created = MenuSync.unwrap(
        await MenuAddonService.createMany(configId, {
          items: batch.map((a) => a.input),
        }),
        "create addons"
      );
      created.forEach((row, i) => addonIdByKey.set(batch[i].key, row.id));
    }

    // Step 4: Sync products Pass 1 (scalars + prices + addons; defer related to Pass 2)
    const productIdByKey = new Map<string, number>();
    const prodUpdatesPass1: UpdateMenuProductItemInput[] = [];
    const prodCreates: PlannedProduct[] = [];

    for (const p of plan.products) {
      const categoryId =
        p.categoryKey !== null ? categoryIdByKey.get(p.categoryKey)! : null;
      const addons: MenuProductAddonInput[] = p.addons.map((a) => ({
        addonId: addonIdByKey.get(a.addonKey)!,
        isBaristaWay: a.isBaristaWay,
      }));

      if (p.existingId !== undefined) {
        productIdByKey.set(p.key, p.existingId);
        if (p.pass1Changed) {
          prodUpdatesPass1.push({
            id: p.existingId,
            categoryId,
            nameEn: p.nameEn,
            nameAr: p.nameAr,
            descriptionEn: p.descriptionEn,
            descriptionAr: p.descriptionAr,
            isAvailable: p.isAvailable,
            badge: p.badge,
            prices: [...p.prices],
            addons,
          });
        }
      } else {
        prodCreates.push(p);
      }
    }

    for (const batch of MenuSync.chunk(prodUpdatesPass1, MAX_BULK_ITEMS)) {
      MenuSync.unwrap(
        await MenuProductService.updateMany(configId, { items: batch }),
        "update products"
      );
    }

    for (const batch of MenuSync.chunk(prodCreates, MAX_BULK_ITEMS)) {
      const inputs: CreateMenuProductInput[] = batch.map((p) => ({
        categoryId:
          p.categoryKey !== null ? categoryIdByKey.get(p.categoryKey)! : null,
        nameEn: p.nameEn,
        nameAr: p.nameAr,
        descriptionEn: p.descriptionEn,
        descriptionAr: p.descriptionAr,
        isAvailable: p.isAvailable,
        badge: p.badge,
        prices: p.prices.map((pr) => ({
          nameEn: pr.nameEn,
          nameAr: pr.nameAr,
          price: pr.price,
          discount: pr.discount,
        })),
        addons: p.addons.map((a) => ({
          addonId: addonIdByKey.get(a.addonKey)!,
          isBaristaWay: a.isBaristaWay,
        })),
        related: [],
      }));
      const created = MenuSync.unwrap(
        await MenuProductService.createMany(configId, { items: inputs }),
        "create products"
      );
      created.forEach((row, i) => productIdByKey.set(batch[i].key, row.id));
    }

    // Step 5: Sync products Pass 2 (related + reorder per category + images)
    const prodRelatedUpdates: UpdateMenuProductItemInput[] = [];
    for (const p of plan.products) {
      const needsRelated =
        p.existingId === undefined
          ? p.relatedKeys.length > 0
          : p.relatedChanged;
      if (needsRelated) {
        prodRelatedUpdates.push({
          id: productIdByKey.get(p.key)!,
          related: p.relatedKeys.map((k) => productIdByKey.get(k)!),
        });
      }
    }
    for (const batch of MenuSync.chunk(prodRelatedUpdates, MAX_BULK_ITEMS)) {
      MenuSync.unwrap(
        await MenuProductService.updateMany(configId, { items: batch }),
        "sync product related links"
      );
    }

    for (const catKey of plan.productReorderCategoryKeys) {
      const categoryId = catKey !== null ? categoryIdByKey.get(catKey)! : null;
      const ids = plan.products
        .filter((p) => p.categoryKey === catKey)
        .map((p) => productIdByKey.get(p.key)!);
      if (ids.length > 0) {
        MenuSync.unwrap(
          await MenuProductService.reorder(configId, { categoryId, ids }),
          `reorder products in category ${catKey ?? "uncategorized"}`
        );
      }
    }

    for (const p of plan.products) {
      const productId = productIdByKey.get(p.key)!;
      if (p.imageAction.kind === "upload") {
        MenuSync.unwrap(
          await MenuProductService.uploadImage(
            configId,
            clientId,
            productId,
            p.imageAction.file
          ),
          `upload image for product "${p.nameEn}"`
        );
      } else if (p.imageAction.kind === "delete") {
        MenuSync.unwrap(
          await MenuProductService.deleteImage(configId, productId),
          `delete image for product "${p.nameEn}"`
        );
      }
    }

    // Step 6: Sync signatures
    if (plan.signaturesChanged) {
      const currentAfterDeletes = MenuSync.unwrap(
        await MenuSignatureService.list(configId),
        "load signatures"
      );
      const currentSigIds = new Set(
        currentAfterDeletes.map((s) => s.productId)
      );
      const desiredSigIds = plan.signatureProductKeys.map((k) =>
        productIdByKey.get(k)!
      );
      const desiredSigSet = new Set(desiredSigIds);

      const toRemove = [...currentSigIds].filter(
        (id) => !desiredSigSet.has(id)
      );
      const toAdd = desiredSigIds.filter((id) => !currentSigIds.has(id));

      for (const batch of MenuSync.chunk(toRemove, MAX_BULK_ITEMS)) {
        MenuSync.unwrap(
          await MenuSignatureService.deleteMany(configId, batch),
          "remove signatures"
        );
      }
      for (const batch of MenuSync.chunk(toAdd, MAX_BULK_ITEMS)) {
        MenuSync.unwrap(
          await MenuSignatureService.createMany(configId, {
            productIds: batch,
          }),
          "add signatures"
        );
      }
      if (desiredSigIds.length > 0) {
        MenuSync.unwrap(
          await MenuSignatureService.reorder(configId, {
            productIds: desiredSigIds,
          }),
          "reorder signatures"
        );
      }
    }

    // Step 7: Sync pairings (update -> create -> reorder)
    const pairingIdByKey = new Map<string, number>();
    const pairingUpdates: UpdateMenuPairingItemInput[] = [];
    const pairingCreates: PlannedPairing[] = [];

    for (const p of plan.pairings) {
      const resolvedItems = p.items.map((item) => ({
        productId: productIdByKey.get(item.productKey)!,
        quantity: item.quantity,
      }));
      if (p.existingId !== undefined) {
        pairingIdByKey.set(p.key, p.existingId);
        if (p.changed) {
          pairingUpdates.push({
            id: p.existingId,
            nameEn: p.nameEn,
            nameAr: p.nameAr,
            price: p.price,
            discount: p.discount,
            isAvailable: p.isAvailable,
            items: resolvedItems,
          });
        }
      } else {
        pairingCreates.push(p);
      }
    }

    for (const batch of MenuSync.chunk(pairingUpdates, MAX_BULK_ITEMS)) {
      MenuSync.unwrap(
        await MenuPairingService.updateMany(configId, { items: batch }),
        "update pairings"
      );
    }
    for (const batch of MenuSync.chunk(pairingCreates, MAX_BULK_ITEMS)) {
      const inputs: CreateMenuPairingInput[] = batch.map((p) => ({
        nameEn: p.nameEn,
        nameAr: p.nameAr,
        price: p.price,
        discount: p.discount,
        isAvailable: p.isAvailable,
        items: p.items.map((item) => ({
          productId: productIdByKey.get(item.productKey)!,
          quantity: item.quantity,
        })),
      }));
      const created = MenuSync.unwrap(
        await MenuPairingService.createMany(configId, { items: inputs }),
        "create pairings"
      );
      created.forEach((row, i) => pairingIdByKey.set(batch[i].key, row.id));
    }
    if (plan.pairingsReordered && plan.pairings.length > 0) {
      MenuSync.unwrap(
        await MenuPairingService.reorder(configId, {
          ids: plan.pairings.map((p) => pairingIdByKey.get(p.key)!),
        }),
        "reorder pairings"
      );
    }

    // Step 8: Sync popup (upload image BEFORE update so enabled=true satisfies DB check)
    if (plan.popup.kind === "delete") {
      MenuSync.unwrap(await MenuPopupService.delete(configId), "delete popup");
    } else if (plan.popup.kind === "upsert") {
      if (plan.popup.imageAction.kind === "upload") {
        MenuSync.unwrap(
          await MenuPopupService.uploadImage(
            configId,
            clientId,
            plan.popup.imageAction.file
          ),
          "upload popup image"
        );
      } else if (plan.popup.imageAction.kind === "delete") {
        MenuSync.unwrap(
          await MenuPopupService.deleteImage(configId),
          "delete popup image"
        );
      }
      if (plan.popup.fieldsChanged) {
        MenuSync.unwrap(
          await MenuPopupService.update(configId, plan.popup.input),
          "update popup"
        );
      }
    }
  }

  private static planCategories(
    rows: readonly SheetCategoryRow[],
    current: readonly MenuCategoryDto[],
    issues: string[]
  ): {
    items: PlannedCategory[];
    deletedIds: number[];
    reordered: boolean;
    keyByNameEn: Map<string, string>;
    keyById: Map<number, string>;
  } {
    const currentById = new Map(current.map((c) => [c.id, c]));
    const seenIds = new Set<number>();
    const seenEn = new Set<string>();
    const seenAr = new Set<string>();
    const keyByNameEn = new Map<string, string>();
    const keyById = new Map<number, string>();
    const items: PlannedCategory[] = [];

    for (const row of rows) {
      const ctx = `Categories row ${row.rowNumber}`;
      const existing = MenuSync.checkRowId(
        row.id,
        currentById,
        seenIds,
        ctx,
        issues
      );

      const parsed = createMenuCategoryInputSchema.safeParse({
        nameEn: row.nameEn,
        nameAr: row.nameAr,
      });
      if (!parsed.success) {
        MenuSync.pushZodIssues(ctx, parsed.error.issues, issues);
        continue;
      }

      const normEn = MenuSync.norm(parsed.data.nameEn);
      const normAr = MenuSync.norm(parsed.data.nameAr);
      if (seenEn.has(normEn)) {
        issues.push(`${ctx}: duplicate nameEn "${parsed.data.nameEn}"`);
      }
      if (seenAr.has(normAr)) {
        issues.push(`${ctx}: duplicate nameAr "${parsed.data.nameAr}"`);
      }
      seenEn.add(normEn);
      seenAr.add(normAr);

      const key =
        existing !== undefined ? `id:${existing.id}` : `new:${row.rowNumber}`;
      keyByNameEn.set(normEn, key);
      if (existing !== undefined) keyById.set(existing.id, key);

      const changed =
        existing === undefined
          ? true
          : existing.name.en !== parsed.data.nameEn ||
            existing.name.ar !== parsed.data.nameAr;

      items.push({
        key,
        existingId: existing?.id,
        input: parsed.data,
        changed,
      });
    }

    const deletedIds = current
      .filter((c) => !seenIds.has(c.id))
      .map((c) => c.id);

    const remainingCurrent = current.filter((c) => seenIds.has(c.id));
    const reordered =
      items.length > 0 &&
      (items.some(
        (item, idx) => item.existingId !== remainingCurrent[idx]?.id
      ) ||
        remainingCurrent.some((c, idx) => c.sortOrder !== idx) ||
        items.length !== remainingCurrent.length);

    return { items, deletedIds, reordered, keyByNameEn, keyById };
  }

  private static planAddons(
    rows: readonly SheetAddonRow[],
    current: readonly MenuAddonDto[],
    issues: string[]
  ): {
    items: PlannedAddon[];
    deletedIds: number[];
    keyByNameEn: Map<string, string>;
    keyById: Map<number, string>;
  } {
    const currentById = new Map(current.map((a) => [a.id, a]));
    const seenIds = new Set<number>();
    const seenEn = new Set<string>();
    const seenAr = new Set<string>();
    const keyByNameEn = new Map<string, string>();
    const keyById = new Map<number, string>();
    const items: PlannedAddon[] = [];

    for (const row of rows) {
      const ctx = `Addons row ${row.rowNumber}`;
      const existing = MenuSync.checkRowId(
        row.id,
        currentById,
        seenIds,
        ctx,
        issues
      );

      const parsed = createMenuAddonInputSchema.safeParse({
        nameEn: row.nameEn,
        nameAr: row.nameAr,
        price: row.price,
        isAvailable: row.isAvailable,
      });
      if (!parsed.success) {
        MenuSync.pushZodIssues(ctx, parsed.error.issues, issues);
        continue;
      }

      const normEn = MenuSync.norm(parsed.data.nameEn);
      const normAr = MenuSync.norm(parsed.data.nameAr);
      if (seenEn.has(normEn)) {
        issues.push(`${ctx}: duplicate nameEn "${parsed.data.nameEn}"`);
      }
      if (seenAr.has(normAr)) {
        issues.push(`${ctx}: duplicate nameAr "${parsed.data.nameAr}"`);
      }
      seenEn.add(normEn);
      seenAr.add(normAr);

      const key =
        existing !== undefined ? `id:${existing.id}` : `new:${row.rowNumber}`;
      keyByNameEn.set(normEn, key);
      if (existing !== undefined) keyById.set(existing.id, key);

      const changed =
        existing === undefined
          ? true
          : existing.name.en !== parsed.data.nameEn ||
            existing.name.ar !== parsed.data.nameAr ||
            existing.price !== parsed.data.price ||
            existing.isAvailable !== parsed.data.isAvailable;

      items.push({
        key,
        existingId: existing?.id,
        input: parsed.data,
        changed,
      });
    }

    const deletedIds = current
      .filter((a) => !seenIds.has(a.id))
      .map((a) => a.id);

    return { items, deletedIds, keyByNameEn, keyById };
  }

  private static async planProducts(
    rows: readonly SheetProductRow[],
    current: readonly MenuProductDto[],
    catPlan: ReturnType<typeof MenuSync.planCategories>,
    addonPlan: ReturnType<typeof MenuSync.planAddons>,
    sheetDir: string,
    issues: string[]
  ): Promise<{
    items: PlannedProduct[];
    deletedIds: number[];
    reorderCategoryKeys: (string | null)[];
    resolveProductRef: (
      ref: string,
      ctx: string,
      issues: string[]
    ) => string | null;
    keyById: Map<number, string>;
  }> {
    const currentById = new Map(current.map((p) => [p.id, p]));
    const seenIds = new Set<number>();

    interface StagedProduct {
      row: SheetProductRow;
      key: string;
      existing?: MenuProductDto;
      categoryKey: string | null;
      categoryNameEn: string;
      validated: CreateMenuProductInput;
      prices: SyncMenuProductPriceInput[];
      addons: { addonKey: string; isBaristaWay: boolean }[];
      imageAction: ImageAction;
    }

    const staged: StagedProduct[] = [];
    const keyById = new Map<number, string>();
    const keysByNameEn = new Map<string, string[]>();
    const keysByCatAndName = new Map<string, string[]>();

    for (const row of rows) {
      const ctx = `Products row ${row.rowNumber}`;
      const existing = MenuSync.checkRowId(
        row.id,
        currentById,
        seenIds,
        ctx,
        issues
      );

      let categoryKey: string | null = null;
      let categoryNameEn = "";
      if (row.category.length > 0) {
        const resolved = MenuSync.resolveCategoryRef(
          row.category,
          catPlan,
          ctx,
          issues
        );
        categoryKey = resolved;
        if (resolved !== null) {
          const catItem = catPlan.items.find((c) => c.key === resolved);
          categoryNameEn = catItem?.input.nameEn ?? "";
        }
      }

      // Resolve addons + baristaWay
      const addonRefs: { addonKey: string; isBaristaWay: boolean }[] = [];
      const seenAddonKeys = new Set<string>();
      const baristaKeys = new Set<string>();

      for (const name of row.baristaWay) {
        const addonKey = MenuSync.resolveAddonRef(
          name,
          addonPlan,
          `${ctx} (baristaWay)`,
          issues
        );
        if (addonKey) baristaKeys.add(addonKey);
      }

      for (const name of row.addons) {
        const addonKey = MenuSync.resolveAddonRef(
          name,
          addonPlan,
          `${ctx} (addons)`,
          issues
        );
        if (!addonKey) continue;
        if (seenAddonKeys.has(addonKey)) {
          issues.push(`${ctx}: duplicate addon "${name}"`);
          continue;
        }
        seenAddonKeys.add(addonKey);
        addonRefs.push({
          addonKey,
          isBaristaWay: baristaKeys.has(addonKey),
        });
      }

      for (const bKey of baristaKeys) {
        if (!seenAddonKeys.has(bKey)) {
          const addonName =
            addonPlan.items.find((a) => a.key === bKey)?.input.nameEn ?? bKey;
          issues.push(
            `${ctx}: baristaWay addon "${addonName}" must also be listed in addons`
          );
        }
      }

      // Validate product scalar + prices + addon count using the real Zod schema
      const parsed = createMenuProductInputSchema.safeParse({
        categoryId: categoryKey !== null ? 1 : null,
        nameEn: row.nameEn,
        nameAr: row.nameAr,
        descriptionEn: row.descriptionEn,
        descriptionAr: row.descriptionAr,
        isAvailable: row.isAvailable,
        badge: row.badge,
        prices: row.prices.map((p) => ({
          nameEn: p.nameEn,
          nameAr: p.nameAr,
          price: p.price,
          discount: p.discount,
        })),
        addons: addonRefs.map((a, idx) => ({
          addonId: idx + 1,
          isBaristaWay: a.isBaristaWay,
        })),
        related: [],
      });

      const imageAction = await MenuSync.resolveImageAction(
        row.image,
        existing?.image ?? null,
        sheetDir,
        ctx,
        issues
      );

      if (!parsed.success) {
        MenuSync.pushZodIssues(ctx, parsed.error.issues, issues);
        continue;
      }

      const prices = MenuSync.matchExistingPriceIds(
        parsed.data.prices,
        existing?.prices ?? []
      );

      const key =
        existing !== undefined ? `id:${existing.id}` : `new:${row.rowNumber}`;
      if (existing !== undefined) keyById.set(existing.id, key);

      const nameKey = MenuSync.norm(parsed.data.nameEn);
      const nameList = keysByNameEn.get(nameKey) ?? [];
      nameList.push(key);
      keysByNameEn.set(nameKey, nameList);

      const catAndNameKey = `${MenuSync.norm(categoryNameEn)}::${nameKey}`;
      const catList = keysByCatAndName.get(catAndNameKey) ?? [];
      catList.push(key);
      keysByCatAndName.set(catAndNameKey, catList);

      staged.push({
        row,
        key,
        existing,
        categoryKey,
        categoryNameEn,
        validated: parsed.data,
        prices,
        addons: addonRefs,
        imageAction,
      });
    }

    const resolveProductRef = (
      rawRef: string,
      ctx: string,
      errList: string[]
    ): string | null => {
      const ref = rawRef.trim();
      if (ref.startsWith("#")) {
        const num = Number(ref.slice(1));
        if (!Number.isInteger(num) || num < 1) {
          errList.push(`${ctx}: invalid product reference "${rawRef}"`);
          return null;
        }
        const k = keyById.get(num);
        if (!k) {
          errList.push(`${ctx}: product ${rawRef} not found in Products tab`);
          return null;
        }
        return k;
      }

      const slashIdx = ref.indexOf("/");
      if (slashIdx !== -1) {
        const catPart = MenuSync.norm(ref.slice(0, slashIdx));
        const prodPart = MenuSync.norm(ref.slice(slashIdx + 1));
        const matches = keysByCatAndName.get(`${catPart}::${prodPart}`) ?? [];
        if (matches.length === 1) return matches[0];
        if (matches.length > 1) {
          errList.push(
            `${ctx}: ambiguous product reference "${rawRef}" (use #<id>)`
          );
          return null;
        }
      }

      const matches = keysByNameEn.get(MenuSync.norm(ref)) ?? [];
      if (matches.length === 1) return matches[0];
      if (matches.length > 1) {
        errList.push(
          `${ctx}: ambiguous product name "${rawRef}" (use "Category / Product" or #<id>)`
        );
        return null;
      }

      errList.push(`${ctx}: unknown product "${rawRef}"`);
      return null;
    };

    const deletedIds = current
      .filter((p) => !seenIds.has(p.id))
      .map((p) => p.id);
    const deletedIdSet = new Set(deletedIds);

    const items: PlannedProduct[] = [];
    for (const s of staged) {
      const ctx = `Products row ${s.row.rowNumber}`;
      const relatedKeys: string[] = [];
      const seenRel = new Set<string>();

      for (const relRef of s.row.related) {
        const targetKey = resolveProductRef(relRef, `${ctx} (related)`, issues);
        if (!targetKey) continue;
        if (targetKey === s.key) {
          issues.push(`${ctx}: product cannot relate to itself ("${relRef}")`);
          continue;
        }
        if (seenRel.has(targetKey)) {
          issues.push(`${ctx}: duplicate related product "${relRef}"`);
          continue;
        }
        seenRel.add(targetKey);
        relatedKeys.push(targetKey);
      }

      if (relatedKeys.length > MAX_BULK_ITEMS) {
        issues.push(
          `${ctx}: too many related products (max ${MAX_BULK_ITEMS})`
        );
      }

      const pass1Changed =
        s.existing === undefined
          ? true
          : !MenuSync.isSameProductPass1(
              s.existing,
              s.categoryKey,
              s.validated,
              s.prices,
              s.addons,
              catPlan.keyById,
              addonPlan.keyById
            );

      const relatedChanged =
        s.existing === undefined
          ? relatedKeys.length > 0
          : !MenuSync.isSameRelated(
              s.existing.related,
              deletedIdSet,
              relatedKeys,
              keyById
            );

      items.push({
        key: s.key,
        existingId: s.existing?.id,
        categoryKey: s.categoryKey,
        nameEn: s.validated.nameEn,
        nameAr: s.validated.nameAr,
        descriptionEn: s.validated.descriptionEn,
        descriptionAr: s.validated.descriptionAr,
        isAvailable: s.validated.isAvailable,
        badge: s.validated.badge,
        prices: s.prices,
        addons: s.addons,
        relatedKeys,
        imageAction: s.imageAction,
        pass1Changed,
        relatedChanged,
      });
    }

    // Determine which categories need product reordering
    const desiredByCat = new Map<string | null, PlannedProduct[]>();
    for (const p of items) {
      const list = desiredByCat.get(p.categoryKey) ?? [];
      list.push(p);
      desiredByCat.set(p.categoryKey, list);
    }

    const reorderCategoryKeys: (string | null)[] = [];
    for (const [catKey, desired] of desiredByCat) {
      if (desired.length === 0) continue;
      const existingCatId =
        catKey !== null
          ? catPlan.items.find((c) => c.key === catKey)?.existingId
          : null;

      if (catKey !== null && existingCatId === undefined) {
        // Brand-new category: createMany appends in order 0..n-1, unless existing products moved into it
        if (desired.some((p) => p.existingId !== undefined)) {
          reorderCategoryKeys.push(catKey);
        }
        continue;
      }

      const currentInCat = current.filter(
        (p) => p.categoryId === existingCatId && !deletedIdSet.has(p.id)
      );
      const orderDiffers =
        desired.length !== currentInCat.length ||
        desired.some((p, idx) => p.existingId !== currentInCat[idx]?.id) ||
        currentInCat.some((p, idx) => p.sortOrder !== idx);

      if (orderDiffers) {
        reorderCategoryKeys.push(catKey);
      }
    }

    return {
      items,
      deletedIds,
      reorderCategoryKeys,
      resolveProductRef,
      keyById,
    };
  }

  private static planSignatures(
    rows: readonly ParsedMenuSheet["signatures"][number][],
    current: readonly MenuSignatureDto[],
    productPlan: Awaited<ReturnType<typeof MenuSync.planProducts>>,
    issues: string[]
  ): {
    productKeys: string[];
    added: number;
    removed: number;
    reordered: boolean;
    changed: boolean;
  } {
    const productKeys: string[] = [];
    const seen = new Set<string>();

    for (const row of rows) {
      const ctx = `Signatures row ${row.rowNumber}`;
      const key = productPlan.resolveProductRef(row.product, ctx, issues);
      if (!key) continue;
      if (seen.has(key)) {
        issues.push(`${ctx}: duplicate signature product "${row.product}"`);
        continue;
      }
      seen.add(key);
      productKeys.push(key);
    }

    const remainingCurrent = current.filter((s) =>
      productPlan.keyById.has(s.productId)
    );
    const currentKeyOrder = remainingCurrent.map((s) =>
      productPlan.keyById.get(s.productId)!
    );
    const currentKeySet = new Set(currentKeyOrder);
    const desiredKeySet = new Set(productKeys);

    const added = productKeys.filter((k) => !currentKeySet.has(k)).length;
    const removed =
      current.length -
      remainingCurrent.filter((s) =>
        desiredKeySet.has(productPlan.keyById.get(s.productId)!)
      ).length;

    const reordered =
      productKeys.length > 0 &&
      (productKeys.length !== currentKeyOrder.length ||
        productKeys.some((k, idx) => k !== currentKeyOrder[idx]) ||
        remainingCurrent.some((s, idx) => s.sortOrder !== idx));

    return {
      productKeys,
      added,
      removed,
      reordered,
      changed: added > 0 || removed > 0 || reordered,
    };
  }

  private static planPairings(
    rows: readonly SheetPairingRow[],
    current: readonly MenuPairingDto[],
    productPlan: Awaited<ReturnType<typeof MenuSync.planProducts>>,
    issues: string[]
  ): {
    items: PlannedPairing[];
    deletedIds: number[];
    reordered: boolean;
  } {
    const currentById = new Map(current.map((p) => [p.id, p]));
    const seenIds = new Set<number>();
    const items: PlannedPairing[] = [];

    for (const row of rows) {
      const ctx = `Pairings row ${row.rowNumber}`;
      const existing = MenuSync.checkRowId(
        row.id,
        currentById,
        seenIds,
        ctx,
        issues
      );

      const resolvedItems: { productKey: string; quantity: number }[] = [];
      const seenProducts = new Set<string>();
      for (const item of row.items) {
        const key = productPlan.resolveProductRef(item.product, ctx, issues);
        if (!key) continue;
        if (seenProducts.has(key)) {
          issues.push(`${ctx}: duplicate product "${item.product}" in items`);
          continue;
        }
        seenProducts.add(key);
        resolvedItems.push({ productKey: key, quantity: item.quantity });
      }

      const parsed = createMenuPairingInputSchema.safeParse({
        nameEn: row.nameEn,
        nameAr: row.nameAr,
        price: row.price,
        discount: row.discount,
        isAvailable: row.isAvailable,
        items: resolvedItems.map((it, idx) => ({
          productId: idx + 1,
          quantity: it.quantity,
        })),
      });
      if (!parsed.success) {
        MenuSync.pushZodIssues(ctx, parsed.error.issues, issues);
        continue;
      }

      const key =
        existing !== undefined ? `id:${existing.id}` : `new:${row.rowNumber}`;
      const changed =
        existing === undefined
          ? true
          : !MenuSync.isSamePairing(
              existing,
              parsed.data,
              resolvedItems,
              productPlan.keyById
            );

      items.push({
        key,
        existingId: existing?.id,
        nameEn: parsed.data.nameEn,
        nameAr: parsed.data.nameAr,
        price: parsed.data.price,
        discount: parsed.data.discount,
        isAvailable: parsed.data.isAvailable,
        items: resolvedItems,
        changed,
      });
    }

    const deletedIds = current
      .filter((p) => !seenIds.has(p.id))
      .map((p) => p.id);

    const remainingCurrent = current.filter((p) => seenIds.has(p.id));
    const reordered =
      items.length > 0 &&
      (items.some(
        (item, idx) => item.existingId !== remainingCurrent[idx]?.id
      ) ||
        remainingCurrent.some((p, idx) => p.sortOrder !== idx) ||
        items.length !== remainingCurrent.length);

    return { items, deletedIds, reordered };
  }

  private static async planPopup(
    row: SheetPopupRow | null,
    current: MenuPopupDto | null,
    sheetDir: string,
    issues: string[]
  ): Promise<PlannedPopup> {
    if (row === null) {
      return current === null ? { kind: "noop" } : { kind: "delete" };
    }

    const ctx = `Popup row ${row.rowNumber}`;
    const imageAction = await MenuSync.resolveImageAction(
      row.image,
      current?.image ?? null,
      sheetDir,
      ctx,
      issues
    );

    const willHaveImage =
      imageAction.kind === "upload" ||
      (imageAction.kind === "keep" && (current?.image ?? null) !== null);

    if (row.enabled && !willHaveImage) {
      issues.push(`${ctx}: cannot set enabled=true without an image`);
    }

    const parsed = updateMenuPopupInputSchema.safeParse({
      enabled: row.enabled,
      targetUrl: row.targetUrl,
      delaySeconds: row.delaySeconds,
    });
    if (!parsed.success) {
      MenuSync.pushZodIssues(ctx, parsed.error.issues, issues);
      return { kind: "noop" };
    }

    const fieldsChanged =
      current === null
        ? true
        : current.enabled !== parsed.data.enabled ||
          current.targetUrl !== parsed.data.targetUrl ||
          current.delaySeconds !== parsed.data.delaySeconds;

    if (!fieldsChanged && imageAction.kind === "keep") {
      return { kind: "noop" };
    }

    return {
      kind: "upsert",
      input: parsed.data,
      fieldsChanged,
      imageAction,
    };
  }

  private static async resolveImageAction(
    rawImage: string,
    existingUrl: string | null,
    sheetDir: string,
    ctx: string,
    issues: string[]
  ): Promise<ImageAction> {
    const trimmed = rawImage.trim();
    if (trimmed.length === 0) {
      return existingUrl !== null ? { kind: "delete" } : { kind: "keep" };
    }

    if (existingUrl !== null && trimmed === existingUrl) {
      return { kind: "keep" };
    }

    if (/^https?:\/\//i.test(trimmed)) {
      issues.push(
        `${ctx}: cannot import external URL "${trimmed}" (keep existing R2 URL or provide a local file path)`
      );
      return { kind: "keep" };
    }

    const absPath = path.resolve(sheetDir, trimmed);
    let info;
    try {
      info = await stat(absPath);
    } catch {
      issues.push(`${ctx}: image file not found "${trimmed}" (${absPath})`);
      return { kind: "keep" };
    }

    if (!info.isFile()) {
      issues.push(`${ctx}: image path is not a file "${trimmed}"`);
      return { kind: "keep" };
    }

    const ext = path.extname(absPath).toLowerCase();
    const mime = EXT_TO_MIME[ext];
    if (!mime) {
      issues.push(
        `${ctx}: unsupported image extension "${ext || "(none)"}" for "${trimmed}" (allowed: ${Object.keys(EXT_TO_MIME).join(", ")})`
      );
      return { kind: "keep" };
    }

    if (info.size === 0) {
      issues.push(`${ctx}: image file is empty "${trimmed}"`);
      return { kind: "keep" };
    }

    if (info.size > MAX_IMAGE_UPLOAD_BYTES) {
      issues.push(
        `${ctx}: image file exceeds 5 MB limit (${info.size} bytes) "${trimmed}"`
      );
      return { kind: "keep" };
    }

    const bytes = await readFile(absPath);
    const file = new File([bytes], path.basename(absPath), { type: mime });
    const parsedFile = imageUploadInputSchema.safeParse({ file });
    if (!parsedFile.success) {
      MenuSync.pushZodIssues(`${ctx} (image)`, parsedFile.error.issues, issues);
      return { kind: "keep" };
    }

    return { kind: "upload", file: parsedFile.data.file, filePath: absPath };
  }

  private static resolveCategoryRef(
    rawRef: string,
    catPlan: ReturnType<typeof MenuSync.planCategories>,
    ctx: string,
    issues: string[]
  ): string | null {
    const trimmed = rawRef.trim();
    if (trimmed.startsWith("#")) {
      const id = Number(trimmed.slice(1));
      const key = Number.isInteger(id) ? catPlan.keyById.get(id) : undefined;
      if (!key) {
        issues.push(`${ctx}: category ${rawRef} not found in Categories tab`);
        return null;
      }
      return key;
    }

    const key = catPlan.keyByNameEn.get(MenuSync.norm(trimmed));
    if (!key) {
      issues.push(`${ctx}: unknown category "${rawRef}"`);
      return null;
    }
    return key;
  }

  private static resolveAddonRef(
    rawRef: string,
    addonPlan: ReturnType<typeof MenuSync.planAddons>,
    ctx: string,
    issues: string[]
  ): string | null {
    const trimmed = rawRef.trim();
    if (trimmed.startsWith("#")) {
      const id = Number(trimmed.slice(1));
      const key = Number.isInteger(id) ? addonPlan.keyById.get(id) : undefined;
      if (!key) {
        issues.push(`${ctx}: addon ${rawRef} not found in Addons tab`);
        return null;
      }
      return key;
    }

    const key = addonPlan.keyByNameEn.get(MenuSync.norm(trimmed));
    if (!key) {
      issues.push(`${ctx}: unknown addon "${rawRef}"`);
      return null;
    }
    return key;
  }

  private static matchExistingPriceIds(
    desired: readonly SheetProductPrice[],
    existing: MenuProductDto["prices"]
  ): SyncMenuProductPriceInput[] {
    const byLabel = new Map<string, number>();
    let unlabeledId: number | undefined;

    for (const row of existing) {
      if (row.name === null) {
        unlabeledId = row.id;
      } else {
        byLabel.set(
          `${MenuSync.norm(row.name.en)}::${MenuSync.norm(row.name.ar)}`,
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
          `${MenuSync.norm(p.nameEn)}::${MenuSync.norm(p.nameAr)}`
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

  private static isSameProductPass1(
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

  private static isSameRelated(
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

  private static isSamePairing(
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

  private static checkRowId<T>(
    id: number | undefined,
    currentById: ReadonlyMap<number, T>,
    seenIds: Set<number>,
    ctx: string,
    issues: string[]
  ): T | undefined {
    if (id === undefined) return undefined;
    if (seenIds.has(id)) {
      issues.push(`${ctx}: duplicate id ${id}`);
      return undefined;
    }
    const existing = currentById.get(id);
    if (!existing) {
      issues.push(`${ctx}: id ${id} does not exist in this client's menu`);
      return undefined;
    }
    seenIds.add(id);
    return existing;
  }

  private static pushZodIssues(
    ctx: string,
    zodIssues: readonly { path: readonly PropertyKey[]; message: string }[],
    issues: string[]
  ): void {
    for (const issue of zodIssues) {
      const loc =
        issue.path.length > 0 ? ` (${issue.path.map(String).join(".")})` : "";
      issues.push(`${ctx}${loc}: ${issue.message}`);
    }
  }

  private static norm(value: string): string {
    return value.trim().toLowerCase();
  }

  private static chunk<T>(items: readonly T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
      out.push(items.slice(i, i + size));
    }
    return out;
  }

  private static unwrap<T>(result: Result<T>, action: string): T {
    if (!result.isSuccess) {
      throw new Error(
        `Failed to ${action}: ${result.error.code}${result.cause ? ` (${String(result.cause)})` : ""}`
      );
    }
    return result.value;
  }
}
