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
import { MenuExporter } from "./export.ts";
import { MenuSheetMapper, type ExportableMenuData } from "./mapper.ts";
import {
  SHEET_NAMES,
  type MenuSheetData,
  type SheetAddonRow,
  type SheetCategoryRow,
  type SheetPairingItemRow,
  type SheetPairingRow,
  type SheetPopupRow,
  type SheetProductAddonRow,
  type SheetProductPriceRow,
  type SheetProductRelatedRow,
  type SheetProductRow,
  type SheetSignatureRow,
} from "./sheet.ts";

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

export interface MenuImportSummary {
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

export interface MenuImportPlan {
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
  readonly summary: MenuImportSummary;
}

const EXT_TO_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
};

export class MenuImporter {
  static async buildPlan(
    configId: number,
    sheet: MenuSheetData,
    sheetDir: string
  ): Promise<Outcome<MenuImportPlan, "invalid_sheet">> {
    const current = await MenuExporter.loadCurrentMenu(configId);
    const issues: string[] = [];

    const catPlan = MenuImporter.planCategories(
      sheet.categories,
      current.categories,
      issues
    );
    const addonPlan = MenuImporter.planAddons(
      sheet.addons,
      current.addons,
      issues
    );
    const productPlan = await MenuImporter.planProducts(
      sheet.products,
      sheet.productPrices,
      sheet.productAddons,
      sheet.productRelated,
      current.products,
      catPlan,
      addonPlan,
      sheetDir,
      issues
    );
    const sigPlan = MenuImporter.planSignatures(
      sheet.signatures,
      current.signatures,
      productPlan,
      issues
    );
    const pairingPlan = MenuImporter.planPairings(
      sheet.pairings,
      sheet.pairingItems,
      current.pairings,
      productPlan,
      issues
    );
    const popupPlan = await MenuImporter.planPopup(
      sheet.popup,
      current.popup,
      sheetDir,
      issues
    );

    if (issues.length > 0) {
      return Outcome.fail("invalid_sheet", issues.join("\n"));
    }

    const summary = MenuImporter.buildSummary(
      current,
      catPlan,
      addonPlan,
      productPlan,
      sigPlan,
      pairingPlan,
      popupPlan
    );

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
    plan: MenuImportPlan
  ): Promise<void> {
    if (!plan.summary.hasChanges) return;

    // Step 1: Delete removed rows leaf-to-parent so FKs and unique names stay collision-free
    for (const batch of MenuImporter.chunk(
      plan.deletedPairingIds,
      MAX_BULK_ITEMS
    )) {
      MenuImporter.unwrap(
        await MenuPairingService.deleteMany(configId, batch),
        "delete removed pairings"
      );
    }
    for (const batch of MenuImporter.chunk(
      plan.deletedProductIds,
      MAX_BULK_ITEMS
    )) {
      MenuImporter.unwrap(
        await MenuProductService.deleteMany(configId, batch),
        "delete removed products"
      );
    }
    for (const batch of MenuImporter.chunk(
      plan.deletedAddonIds,
      MAX_BULK_ITEMS
    )) {
      MenuImporter.unwrap(
        await MenuAddonService.deleteMany(configId, batch),
        "delete removed addons"
      );
    }
    for (const batch of MenuImporter.chunk(
      plan.deletedCategoryIds,
      MAX_BULK_ITEMS
    )) {
      MenuImporter.unwrap(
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
        if (c.changed) catUpdates.push({ id: c.existingId, ...c.input });
      } else {
        catCreates.push(c);
      }
    }
    for (const batch of MenuImporter.chunk(catUpdates, MAX_BULK_ITEMS)) {
      MenuImporter.unwrap(
        await MenuCategoryService.updateMany(configId, { items: batch }),
        "update categories"
      );
    }
    for (const batch of MenuImporter.chunk(catCreates, MAX_BULK_ITEMS)) {
      const created = MenuImporter.unwrap(
        await MenuCategoryService.createMany(configId, {
          items: batch.map((c) => c.input),
        }),
        "create categories"
      );
      created.forEach((row, i) => categoryIdByKey.set(batch[i].key, row.id));
    }
    if (plan.categoriesReordered && plan.categories.length > 0) {
      MenuImporter.unwrap(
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
        if (a.changed) addonUpdates.push({ id: a.existingId, ...a.input });
      } else {
        addonCreates.push(a);
      }
    }
    for (const batch of MenuImporter.chunk(addonUpdates, MAX_BULK_ITEMS)) {
      MenuImporter.unwrap(
        await MenuAddonService.updateMany(configId, { items: batch }),
        "update addons"
      );
    }
    for (const batch of MenuImporter.chunk(addonCreates, MAX_BULK_ITEMS)) {
      const created = MenuImporter.unwrap(
        await MenuAddonService.createMany(configId, {
          items: batch.map((a) => a.input),
        }),
        "create addons"
      );
      created.forEach((row, i) => addonIdByKey.set(batch[i].key, row.id));
    }

    // Step 4: Products Pass 1 (scalars + prices + addons; defer related to Pass 2)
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

    for (const batch of MenuImporter.chunk(prodUpdatesPass1, MAX_BULK_ITEMS)) {
      MenuImporter.unwrap(
        await MenuProductService.updateMany(configId, { items: batch }),
        "update products"
      );
    }
    for (const batch of MenuImporter.chunk(prodCreates, MAX_BULK_ITEMS)) {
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
      const created = MenuImporter.unwrap(
        await MenuProductService.createMany(configId, { items: inputs }),
        "create products"
      );
      created.forEach((row, i) => productIdByKey.set(batch[i].key, row.id));
    }

    // Step 5: Products Pass 2 (related + per-category reorder + images)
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
    for (const batch of MenuImporter.chunk(
      prodRelatedUpdates,
      MAX_BULK_ITEMS
    )) {
      MenuImporter.unwrap(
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
        MenuImporter.unwrap(
          await MenuProductService.reorder(configId, { categoryId, ids }),
          `reorder products in category ${catKey ?? "uncategorized"}`
        );
      }
    }

    for (const p of plan.products) {
      const productId = productIdByKey.get(p.key)!;
      if (p.imageAction.kind === "upload") {
        MenuImporter.unwrap(
          await MenuProductService.uploadImage(
            configId,
            clientId,
            productId,
            p.imageAction.file
          ),
          `upload image for product "${p.nameEn}"`
        );
      } else if (p.imageAction.kind === "delete") {
        MenuImporter.unwrap(
          await MenuProductService.deleteImage(configId, productId),
          `delete image for product "${p.nameEn}"`
        );
      }
    }

    // Step 6: Sync signatures
    if (plan.signaturesChanged) {
      const currentAfterDeletes = MenuImporter.unwrap(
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

      for (const batch of MenuImporter.chunk(toRemove, MAX_BULK_ITEMS)) {
        MenuImporter.unwrap(
          await MenuSignatureService.deleteMany(configId, batch),
          "remove signatures"
        );
      }
      for (const batch of MenuImporter.chunk(toAdd, MAX_BULK_ITEMS)) {
        MenuImporter.unwrap(
          await MenuSignatureService.createMany(configId, {
            productIds: batch,
          }),
          "add signatures"
        );
      }
      if (desiredSigIds.length > 0) {
        MenuImporter.unwrap(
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

    for (const batch of MenuImporter.chunk(pairingUpdates, MAX_BULK_ITEMS)) {
      MenuImporter.unwrap(
        await MenuPairingService.updateMany(configId, { items: batch }),
        "update pairings"
      );
    }
    for (const batch of MenuImporter.chunk(pairingCreates, MAX_BULK_ITEMS)) {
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
      const created = MenuImporter.unwrap(
        await MenuPairingService.createMany(configId, { items: inputs }),
        "create pairings"
      );
      created.forEach((row, i) => pairingIdByKey.set(batch[i].key, row.id));
    }
    if (plan.pairingsReordered && plan.pairings.length > 0) {
      MenuImporter.unwrap(
        await MenuPairingService.reorder(configId, {
          ids: plan.pairings.map((p) => pairingIdByKey.get(p.key)!),
        }),
        "reorder pairings"
      );
    }

    // Step 8: Sync popup (upload image before update so enabled=true satisfies DB check)
    if (plan.popup.kind === "delete") {
      MenuImporter.unwrap(
        await MenuPopupService.delete(configId),
        "delete popup"
      );
    } else if (plan.popup.kind === "upsert") {
      if (plan.popup.imageAction.kind === "upload") {
        MenuImporter.unwrap(
          await MenuPopupService.uploadImage(
            configId,
            clientId,
            plan.popup.imageAction.file
          ),
          "upload popup image"
        );
      } else if (plan.popup.imageAction.kind === "delete") {
        MenuImporter.unwrap(
          await MenuPopupService.deleteImage(configId),
          "delete popup image"
        );
      }
      if (plan.popup.fieldsChanged) {
        MenuImporter.unwrap(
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
  ) {
    const currentById = new Map(current.map((c) => [c.id, c]));
    const seenIds = new Set<number>();
    const seenEn = new Set<string>();
    const seenAr = new Set<string>();
    const keyByNameEn = new Map<string, string>();
    const keyById = new Map<number, string>();
    const items: PlannedCategory[] = [];

    for (const row of rows) {
      const ctx = `${SHEET_NAMES.categories} row ${row.rowNumber}`;
      const existing = MenuImporter.checkRowId(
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
        MenuImporter.pushZodIssues(ctx, parsed.error.issues, issues);
        continue;
      }

      const normEn = MenuSheetMapper.norm(parsed.data.nameEn);
      const normAr = MenuSheetMapper.norm(parsed.data.nameAr);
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
  ) {
    const currentById = new Map(current.map((a) => [a.id, a]));
    const seenIds = new Set<number>();
    const seenEn = new Set<string>();
    const seenAr = new Set<string>();
    const keyByNameEn = new Map<string, string>();
    const keyById = new Map<number, string>();
    const items: PlannedAddon[] = [];

    for (const row of rows) {
      const ctx = `${SHEET_NAMES.addons} row ${row.rowNumber}`;
      const existing = MenuImporter.checkRowId(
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
        MenuImporter.pushZodIssues(ctx, parsed.error.issues, issues);
        continue;
      }

      const normEn = MenuSheetMapper.norm(parsed.data.nameEn);
      const normAr = MenuSheetMapper.norm(parsed.data.nameAr);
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
    priceRows: readonly SheetProductPriceRow[],
    addonRows: readonly SheetProductAddonRow[],
    relatedRows: readonly SheetProductRelatedRow[],
    current: readonly MenuProductDto[],
    catPlan: ReturnType<typeof MenuImporter.planCategories>,
    addonPlan: ReturnType<typeof MenuImporter.planAddons>,
    sheetDir: string,
    issues: string[]
  ) {
    const currentById = new Map(current.map((p) => [p.id, p]));
    const seenIds = new Set<number>();

    interface ProductShell {
      row: SheetProductRow;
      key: string;
      existing?: MenuProductDto;
      categoryKey: string | null;
      imageAction: ImageAction;
    }

    const shells: ProductShell[] = [];
    const keyById = new Map<number, string>();
    const keysByNameEn = new Map<string, string[]>();
    const keysByCatAndName = new Map<string, string[]>();

    for (const row of rows) {
      const ctx = `${SHEET_NAMES.products} row ${row.rowNumber}`;
      const existing = MenuImporter.checkRowId(
        row.id,
        currentById,
        seenIds,
        ctx,
        issues
      );

      let categoryKey: string | null = null;
      let categoryNameEn = "";
      if (row.category.length > 0) {
        categoryKey = MenuImporter.resolveCategoryRef(
          row.category,
          catPlan,
          ctx,
          issues
        );
        if (categoryKey !== null) {
          categoryNameEn =
            catPlan.items.find((c) => c.key === categoryKey)?.input.nameEn ??
            "";
        }
      }

      const imageAction = await MenuImporter.resolveImageAction(
        row.image,
        existing?.image ?? null,
        sheetDir,
        ctx,
        issues
      );

      const key =
        existing !== undefined ? `id:${existing.id}` : `new:${row.rowNumber}`;
      if (existing !== undefined) keyById.set(existing.id, key);

      const nameKey = MenuSheetMapper.norm(row.nameEn);
      if (nameKey.length > 0) {
        const list = keysByNameEn.get(nameKey) ?? [];
        list.push(key);
        keysByNameEn.set(nameKey, list);

        const catAndNameKey = `${MenuSheetMapper.norm(categoryNameEn)}::${nameKey}`;
        const catList = keysByCatAndName.get(catAndNameKey) ?? [];
        catList.push(key);
        keysByCatAndName.set(catAndNameKey, catList);
      }

      shells.push({ row, key, existing, categoryKey, imageAction });
    }

    const resolveProductRef = (
      rawRef: string,
      ctx: string,
      errList: string[]
    ): string | null => {
      const ref = rawRef.trim();
      if (ref.length === 0) {
        errList.push(`${ctx}: product reference is required`);
        return null;
      }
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
        const catPart = MenuSheetMapper.norm(ref.slice(0, slashIdx));
        const prodPart = MenuSheetMapper.norm(ref.slice(slashIdx + 1));
        const matches = keysByCatAndName.get(`${catPart}::${prodPart}`) ?? [];
        if (matches.length === 1) return matches[0];
        if (matches.length > 1) {
          errList.push(
            `${ctx}: ambiguous product reference "${rawRef}" (use #<id>)`
          );
          return null;
        }
      }

      const matches = keysByNameEn.get(MenuSheetMapper.norm(ref)) ?? [];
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

    // Group child tabs by product key
    const pricesByProduct = new Map<string, SheetProductPriceRow[]>();
    for (const pr of priceRows) {
      const ctx = `${SHEET_NAMES.productPrices} row ${pr.rowNumber}`;
      const key = resolveProductRef(pr.product, ctx, issues);
      if (!key) continue;
      const list = pricesByProduct.get(key) ?? [];
      list.push(pr);
      pricesByProduct.set(key, list);
    }

    const addonsByProduct = new Map<
      string,
      { addonKey: string; isBaristaWay: boolean }[]
    >();
    const seenAddonsByProduct = new Map<string, Set<string>>();
    for (const ar of addonRows) {
      const ctx = `${SHEET_NAMES.productAddons} row ${ar.rowNumber}`;
      const productKey = resolveProductRef(ar.product, ctx, issues);
      const addonKey = MenuImporter.resolveAddonRef(
        ar.addon,
        addonPlan,
        ctx,
        issues
      );
      if (!productKey || !addonKey) continue;

      const seen = seenAddonsByProduct.get(productKey) ?? new Set<string>();
      if (seen.has(addonKey)) {
        issues.push(
          `${ctx}: duplicate addon "${ar.addon}" for product "${ar.product}"`
        );
        continue;
      }
      seen.add(addonKey);
      seenAddonsByProduct.set(productKey, seen);

      const list = addonsByProduct.get(productKey) ?? [];
      list.push({ addonKey, isBaristaWay: ar.isBaristaWay });
      addonsByProduct.set(productKey, list);
    }

    const relatedByProduct = new Map<string, string[]>();
    const seenRelatedByProduct = new Map<string, Set<string>>();
    for (const rr of relatedRows) {
      const ctx = `${SHEET_NAMES.productRelated} row ${rr.rowNumber}`;
      const productKey = resolveProductRef(rr.product, ctx, issues);
      const targetKey = resolveProductRef(rr.relatedProduct, ctx, issues);
      if (!productKey || !targetKey) continue;

      if (productKey === targetKey) {
        issues.push(`${ctx}: product "${rr.product}" cannot relate to itself`);
        continue;
      }
      const seen = seenRelatedByProduct.get(productKey) ?? new Set<string>();
      if (seen.has(targetKey)) {
        issues.push(
          `${ctx}: duplicate related product "${rr.relatedProduct}" for "${rr.product}"`
        );
        continue;
      }
      seen.add(targetKey);
      seenRelatedByProduct.set(productKey, seen);

      const list = relatedByProduct.get(productKey) ?? [];
      list.push(targetKey);
      relatedByProduct.set(productKey, list);
    }

    const deletedIds = current
      .filter((p) => !seenIds.has(p.id))
      .map((p) => p.id);
    const deletedIdSet = new Set(deletedIds);

    const items: PlannedProduct[] = [];
    for (const s of shells) {
      const ctx = `${SHEET_NAMES.products} row ${s.row.rowNumber}`;
      const rawPrices = pricesByProduct.get(s.key) ?? [];
      const addonRefs = addonsByProduct.get(s.key) ?? [];
      const relatedKeys = relatedByProduct.get(s.key) ?? [];

      const parsed = createMenuProductInputSchema.safeParse({
        categoryId: s.categoryKey !== null ? 1 : null,
        nameEn: s.row.nameEn,
        nameAr: s.row.nameAr,
        descriptionEn: s.row.descriptionEn,
        descriptionAr: s.row.descriptionAr,
        isAvailable: s.row.isAvailable,
        badge: s.row.badge,
        prices: rawPrices.map((p) => ({
          nameEn: p.nameEn,
          nameAr: p.nameAr,
          price: p.price,
          discount: p.discount,
        })),
        addons: addonRefs.map((a, idx) => ({
          addonId: idx + 1,
          isBaristaWay: a.isBaristaWay,
        })),
        related: relatedKeys.map((_, idx) => idx + 1),
      });

      if (!parsed.success) {
        MenuImporter.pushZodIssues(ctx, parsed.error.issues, issues);
        continue;
      }

      const prices = MenuSheetMapper.matchExistingPriceIds(
        parsed.data.prices,
        s.existing?.prices ?? []
      );

      const pass1Changed =
        s.existing === undefined
          ? true
          : !MenuSheetMapper.isSameProductPass1(
              s.existing,
              s.categoryKey,
              parsed.data,
              prices,
              addonRefs,
              catPlan.keyById,
              addonPlan.keyById
            );

      const relatedChanged =
        s.existing === undefined
          ? relatedKeys.length > 0
          : !MenuSheetMapper.isSameRelated(
              s.existing.related,
              deletedIdSet,
              relatedKeys,
              keyById
            );

      items.push({
        key: s.key,
        existingId: s.existing?.id,
        categoryKey: s.categoryKey,
        nameEn: parsed.data.nameEn,
        nameAr: parsed.data.nameAr,
        descriptionEn: parsed.data.descriptionEn,
        descriptionAr: parsed.data.descriptionAr,
        isAvailable: parsed.data.isAvailable,
        badge: parsed.data.badge,
        prices,
        addons: addonRefs,
        relatedKeys,
        imageAction: s.imageAction,
        pass1Changed,
        relatedChanged,
      });
    }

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

      if (orderDiffers) reorderCategoryKeys.push(catKey);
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
    rows: readonly SheetSignatureRow[],
    current: readonly MenuSignatureDto[],
    productPlan: Awaited<ReturnType<typeof MenuImporter.planProducts>>,
    issues: string[]
  ) {
    const productKeys: string[] = [];
    const seen = new Set<string>();

    for (const row of rows) {
      const ctx = `${SHEET_NAMES.signatures} row ${row.rowNumber}`;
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
    itemRows: readonly SheetPairingItemRow[],
    current: readonly MenuPairingDto[],
    productPlan: Awaited<ReturnType<typeof MenuImporter.planProducts>>,
    issues: string[]
  ) {
    const currentById = new Map(current.map((p) => [p.id, p]));
    const seenIds = new Set<number>();

    interface PairingShell {
      row: SheetPairingRow;
      key: string;
      existing?: MenuPairingDto;
    }

    const shells: PairingShell[] = [];
    const keyById = new Map<number, string>();
    const keysByNameEn = new Map<string, string[]>();

    for (const row of rows) {
      const ctx = `${SHEET_NAMES.pairings} row ${row.rowNumber}`;
      const existing = MenuImporter.checkRowId(
        row.id,
        currentById,
        seenIds,
        ctx,
        issues
      );
      const key =
        existing !== undefined ? `id:${existing.id}` : `new:${row.rowNumber}`;
      if (existing !== undefined) keyById.set(existing.id, key);

      const nameKey = MenuSheetMapper.norm(row.nameEn);
      if (nameKey.length > 0) {
        const list = keysByNameEn.get(nameKey) ?? [];
        list.push(key);
        keysByNameEn.set(nameKey, list);
      }

      shells.push({ row, key, existing });
    }

    const resolvePairingRef = (rawRef: string, ctx: string): string | null => {
      const ref = rawRef.trim();
      if (ref.length === 0) {
        issues.push(`${ctx}: pairing reference is required`);
        return null;
      }
      if (ref.startsWith("#")) {
        const num = Number(ref.slice(1));
        const key = Number.isInteger(num) ? keyById.get(num) : undefined;
        if (!key) {
          issues.push(`${ctx}: pairing ${rawRef} not found in Pairings tab`);
          return null;
        }
        return key;
      }
      const matches = keysByNameEn.get(MenuSheetMapper.norm(ref)) ?? [];
      if (matches.length === 1) return matches[0];
      if (matches.length > 1) {
        issues.push(`${ctx}: ambiguous pairing name "${rawRef}" (use #<id>)`);
        return null;
      }
      issues.push(`${ctx}: unknown pairing "${rawRef}"`);
      return null;
    };

    const itemsByPairing = new Map<
      string,
      { productKey: string; quantity: number }[]
    >();
    const seenByPairing = new Map<string, Set<string>>();

    for (const ir of itemRows) {
      const ctx = `${SHEET_NAMES.pairingItems} row ${ir.rowNumber}`;
      const pairingKey = resolvePairingRef(ir.pairing, ctx);
      const productKey = productPlan.resolveProductRef(ir.product, ctx, issues);
      if (!pairingKey || !productKey) continue;

      const seen = seenByPairing.get(pairingKey) ?? new Set<string>();
      if (seen.has(productKey)) {
        issues.push(
          `${ctx}: duplicate product "${ir.product}" in pairing "${ir.pairing}"`
        );
        continue;
      }
      seen.add(productKey);
      seenByPairing.set(pairingKey, seen);

      const list = itemsByPairing.get(pairingKey) ?? [];
      list.push({ productKey, quantity: ir.quantity });
      itemsByPairing.set(pairingKey, list);
    }

    const items: PlannedPairing[] = [];
    for (const s of shells) {
      const ctx = `${SHEET_NAMES.pairings} row ${s.row.rowNumber}`;
      const resolvedItems = itemsByPairing.get(s.key) ?? [];

      const parsed = createMenuPairingInputSchema.safeParse({
        nameEn: s.row.nameEn,
        nameAr: s.row.nameAr,
        price: s.row.price,
        discount: s.row.discount,
        isAvailable: s.row.isAvailable,
        items: resolvedItems.map((it, idx) => ({
          productId: idx + 1,
          quantity: it.quantity,
        })),
      });
      if (!parsed.success) {
        MenuImporter.pushZodIssues(ctx, parsed.error.issues, issues);
        continue;
      }

      const changed =
        s.existing === undefined
          ? true
          : !MenuSheetMapper.isSamePairing(
              s.existing,
              parsed.data,
              resolvedItems,
              productPlan.keyById
            );

      items.push({
        key: s.key,
        existingId: s.existing?.id,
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

    const ctx = `${SHEET_NAMES.popup} row ${row.rowNumber}`;
    const imageAction = await MenuImporter.resolveImageAction(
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
      MenuImporter.pushZodIssues(ctx, parsed.error.issues, issues);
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

    return { kind: "upsert", input: parsed.data, fieldsChanged, imageAction };
  }

  private static buildSummary(
    current: ExportableMenuData,
    catPlan: ReturnType<typeof MenuImporter.planCategories>,
    addonPlan: ReturnType<typeof MenuImporter.planAddons>,
    productPlan: Awaited<ReturnType<typeof MenuImporter.planProducts>>,
    sigPlan: ReturnType<typeof MenuImporter.planSignatures>,
    pairingPlan: ReturnType<typeof MenuImporter.planPairings>,
    popupPlan: PlannedPopup
  ): MenuImportSummary {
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

    const popupState: MenuImportSummary["popup"] =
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

    return {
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
      MenuImporter.pushZodIssues(
        `${ctx} (image)`,
        parsedFile.error.issues,
        issues
      );
      return { kind: "keep" };
    }

    return { kind: "upload", file: parsedFile.data.file, filePath: absPath };
  }

  private static resolveCategoryRef(
    rawRef: string,
    catPlan: ReturnType<typeof MenuImporter.planCategories>,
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

    const key = catPlan.keyByNameEn.get(MenuSheetMapper.norm(trimmed));
    if (!key) {
      issues.push(`${ctx}: unknown category "${rawRef}"`);
      return null;
    }
    return key;
  }

  private static resolveAddonRef(
    rawRef: string,
    addonPlan: ReturnType<typeof MenuImporter.planAddons>,
    ctx: string,
    issues: string[]
  ): string | null {
    const trimmed = rawRef.trim();
    if (trimmed.length === 0) {
      issues.push(`${ctx}: addon reference is required`);
      return null;
    }
    if (trimmed.startsWith("#")) {
      const id = Number(trimmed.slice(1));
      const key = Number.isInteger(id) ? addonPlan.keyById.get(id) : undefined;
      if (!key) {
        issues.push(`${ctx}: addon ${rawRef} not found in Addons tab`);
        return null;
      }
      return key;
    }

    const key = addonPlan.keyByNameEn.get(MenuSheetMapper.norm(trimmed));
    if (!key) {
      issues.push(`${ctx}: unknown addon "${rawRef}"`);
      return null;
    }
    return key;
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
