import { mkdir } from "node:fs/promises";
import path from "node:path";
import readXlsxFile, {
  type CellValue,
  type Row as ReadRow,
  type SheetData as ReadSheetData,
} from "read-excel-file/node";
import writeXlsxFile, {
  type Cell,
  type FileContent,
  type Row,
  type Sheet,
} from "write-excel-file/node";
import type { MenuAddonDto } from "../../routes/menu/dtos/read/addons.ts";
import type { MenuCategoryDto } from "../../routes/menu/dtos/read/categories.ts";
import type { MenuPairingDto } from "../../routes/menu/dtos/read/pairings.ts";
import type { MenuPopupDto } from "../../routes/menu/dtos/read/popup.ts";
import type { MenuProductDto } from "../../routes/menu/dtos/read/products.ts";
import type { MenuSignatureDto } from "../../routes/menu/dtos/read/signatures.ts";

export interface ExportableMenuData {
  readonly categories: readonly MenuCategoryDto[];
  readonly addons: readonly MenuAddonDto[];
  readonly products: readonly MenuProductDto[];
  readonly signatures: readonly MenuSignatureDto[];
  readonly pairings: readonly MenuPairingDto[];
  readonly popup: MenuPopupDto | null;
}

export interface SheetCategoryRow {
  readonly rowNumber: number;
  readonly id?: number;
  readonly nameEn: string;
  readonly nameAr: string;
}

export interface SheetAddonRow {
  readonly rowNumber: number;
  readonly id?: number;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly price: number;
  readonly isAvailable: boolean;
}

export interface SheetProductPrice {
  readonly nameEn: string | null;
  readonly nameAr: string | null;
  readonly price: number;
  readonly discount: number;
}

export interface SheetProductRow {
  readonly rowNumber: number;
  readonly id?: number;
  readonly category: string;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly descriptionEn: string;
  readonly descriptionAr: string;
  readonly isAvailable: boolean;
  readonly badge: string | null;
  readonly prices: readonly SheetProductPrice[];
  readonly addons: readonly string[];
  readonly baristaWay: readonly string[];
  readonly related: readonly string[];
  readonly image: string;
}

export interface SheetSignatureRow {
  readonly rowNumber: number;
  readonly product: string;
}

export interface SheetPairingItemRef {
  readonly product: string;
  readonly quantity: number;
}

export interface SheetPairingRow {
  readonly rowNumber: number;
  readonly id?: number;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly price: number;
  readonly discount: number;
  readonly isAvailable: boolean;
  readonly items: readonly SheetPairingItemRef[];
}

export interface SheetPopupRow {
  readonly rowNumber: number;
  readonly enabled: boolean;
  readonly targetUrl: string | null;
  readonly delaySeconds: number;
  readonly image: string;
}

export interface ParsedMenuSheet {
  readonly categories: readonly SheetCategoryRow[];
  readonly addons: readonly SheetAddonRow[];
  readonly products: readonly SheetProductRow[];
  readonly signatures: readonly SheetSignatureRow[];
  readonly pairings: readonly SheetPairingRow[];
  readonly popup: SheetPopupRow | null;
}

export class MenuSheetError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(issues.join("\n"));
    this.name = "MenuSheetError";
    this.issues = issues;
  }
}

const SHEET_NAMES = {
  categories: "Categories",
  addons: "Addons",
  products: "Products",
  signatures: "Signatures",
  pairings: "Pairings",
  popup: "Popup",
} as const;

const HEADERS = {
  categories: ["id", "nameEn", "nameAr"],
  addons: ["id", "nameEn", "nameAr", "price", "isAvailable"],
  products: [
    "id",
    "category",
    "nameEn",
    "nameAr",
    "descriptionEn",
    "descriptionAr",
    "isAvailable",
    "badge",
    "prices",
    "addons",
    "baristaWay",
    "related",
    "image",
  ],
  signatures: ["product"],
  pairings: [
    "id",
    "nameEn",
    "nameAr",
    "price",
    "discount",
    "isAvailable",
    "items",
  ],
  popup: ["enabled", "targetUrl", "delaySeconds", "image"],
} as const;

const COLUMN_WIDTHS = {
  categories: [10, 26, 26],
  addons: [10, 24, 24, 12, 14],
  products: [10, 22, 26, 26, 36, 36, 14, 14, 34, 28, 24, 28, 42],
  signatures: [30],
  pairings: [10, 26, 26, 12, 12, 14, 38],
  popup: [12, 42, 14, 42],
} as const;

export class MenuSheet {
  static async writeTemplate(filePath: string): Promise<void> {
    const sample: ExportableMenuData = {
      categories: [
        {
          id: 0,
          name: { en: "Hot Coffee", ar: "قهوة ساخنة" },
          sortOrder: 0,
        },
        {
          id: 0,
          name: { en: "Bakery", ar: "مخبوزات" },
          sortOrder: 1,
        },
      ],
      addons: [
        {
          id: 0,
          name: { en: "Extra Shot", ar: "شوت إضافي" },
          price: 25,
          isAvailable: true,
        },
        {
          id: 0,
          name: { en: "Oat Milk", ar: "حليب شوفان" },
          price: 30,
          isAvailable: true,
        },
      ],
      products: [
        {
          id: 1,
          categoryId: 1,
          name: { en: "Espresso", ar: "إسبريسو" },
          description: {
            en: "Bold single shot of espresso.",
            ar: "شوت إسبريسو مركز.",
          },
          image: null,
          isAvailable: true,
          badge: "top",
          sortOrder: 0,
          prices: [
            {
              id: 0,
              name: null,
              price: 65,
              discount: 0,
              final: 65,
              sortOrder: 0,
            },
          ],
          addons: [{ id: 0, addonId: 1, isBaristaWay: false, sortOrder: 0 }],
          related: [{ id: 0, relatedProductId: 2, sortOrder: 0 }],
        },
        {
          id: 2,
          categoryId: 2,
          name: { en: "Butter Croissant", ar: "كرواسون بالزبدة" },
          description: {
            en: "Fresh flaky croissant.",
            ar: "كرواسون طازج مقرمش.",
          },
          image: null,
          isAvailable: true,
          badge: null,
          sortOrder: 0,
          prices: [
            {
              id: 0,
              name: { en: "Regular", ar: "عادي" },
              price: 55,
              discount: 0,
              final: 55,
              sortOrder: 0,
            },
            {
              id: 0,
              name: { en: "Large", ar: "كبير" },
              price: 80,
              discount: 10,
              final: 70,
              sortOrder: 1,
            },
          ],
          addons: [],
          related: [{ id: 0, relatedProductId: 1, sortOrder: 0 }],
        },
      ],
      signatures: [{ id: 0, productId: 1, sortOrder: 0 }],
      pairings: [
        {
          id: 0,
          name: { en: "Morning Combo", ar: "كومبو الصباح" },
          price: 110,
          discount: 10,
          final: 100,
          isAvailable: true,
          sortOrder: 0,
          items: [
            { id: 0, productId: 1, quantity: 1, sortOrder: 0 },
            { id: 0, productId: 2, quantity: 1, sortOrder: 1 },
          ],
        },
      ],
      popup: {
        enabled: false,
        image: null,
        targetUrl: "https://example.com/offer",
        delaySeconds: 2,
      },
    };

    const categoriesWithFakeIds: MenuCategoryDto[] = [
      { ...sample.categories[0], id: 1 },
      { ...sample.categories[1], id: 2 },
    ];
    const addonsWithFakeIds: MenuAddonDto[] = [
      { ...sample.addons[0], id: 1 },
      { ...sample.addons[1], id: 2 },
    ];

    await MenuSheet.writeWorkbook(
      {
        ...sample,
        categories: categoriesWithFakeIds,
        addons: addonsWithFakeIds,
      },
      filePath,
      { includeIds: false }
    );
  }

  static async exportWorkbook(
    menu: ExportableMenuData,
    filePath: string
  ): Promise<void> {
    await MenuSheet.writeWorkbook(menu, filePath, { includeIds: true });
  }

  static async parseWorkbook(filePath: string): Promise<ParsedMenuSheet> {
    const rawSheets = await readXlsxFile(filePath);
    const byName = new Map<string, ReadSheetData>();
    for (const sheet of rawSheets) {
      byName.set(sheet.sheet.trim().toLowerCase(), sheet.data);
    }

    const issues: string[] = [];

    const categoriesRows = byName.get(SHEET_NAMES.categories.toLowerCase());
    if (!categoriesRows) {
      issues.push(`Missing required tab "${SHEET_NAMES.categories}"`);
    }
    const productsRows = byName.get(SHEET_NAMES.products.toLowerCase());
    if (!productsRows) {
      issues.push(`Missing required tab "${SHEET_NAMES.products}"`);
    }
    if (issues.length > 0) {
      throw new MenuSheetError(issues);
    }

    const categories = MenuSheet.parseCategories(categoriesRows!, issues);
    const addons = MenuSheet.parseAddons(
      byName.get(SHEET_NAMES.addons.toLowerCase()),
      issues
    );
    const products = MenuSheet.parseProducts(productsRows!, issues);
    const signatures = MenuSheet.parseSignatures(
      byName.get(SHEET_NAMES.signatures.toLowerCase()),
      issues
    );
    const pairings = MenuSheet.parsePairings(
      byName.get(SHEET_NAMES.pairings.toLowerCase()),
      issues
    );
    const popup = MenuSheet.parsePopup(
      byName.get(SHEET_NAMES.popup.toLowerCase()),
      issues
    );

    if (issues.length > 0) {
      throw new MenuSheetError(issues);
    }

    return { categories, addons, products, signatures, pairings, popup };
  }

  private static async writeWorkbook(
    menu: ExportableMenuData,
    filePath: string,
    options: { includeIds: boolean }
  ): Promise<void> {
    const categoryNameById = new Map(
      menu.categories.map((c) => [c.id, c.name.en])
    );
    const addonNameById = new Map(menu.addons.map((a) => [a.id, a.name.en]));
    const productRefById = MenuSheet.buildProductRefMap(
      menu.products,
      categoryNameById
    );

    const makeHeader = (cols: readonly string[]): Row =>
      cols.map((col) => ({
        value: col,
        type: String,
        fontWeight: "bold" as const,
        backgroundColor: "#EFEFEF",
      }));

    const categoryRows: Row[] = [
      makeHeader(HEADERS.categories),
      ...menu.categories.map((c): Row => [
        options.includeIds ? c.id : null,
        c.name.en,
        c.name.ar,
      ]),
    ];

    const addonRows: Row[] = [
      makeHeader(HEADERS.addons),
      ...menu.addons.map((a): Row => [
        options.includeIds ? a.id : null,
        a.name.en,
        a.name.ar,
        a.price,
        a.isAvailable,
      ]),
    ];

    const productRows: Row[] = [
      makeHeader(HEADERS.products),
      ...menu.products.map((p): Row => {
        const categoryName =
          p.categoryId !== null
            ? (categoryNameById.get(p.categoryId) ?? "")
            : "";
        const addonNames = p.addons
          .map((a) => addonNameById.get(a.addonId))
          .filter((name): name is string => name !== undefined)
          .join(", ");
        const baristaNames = p.addons
          .filter((a) => a.isBaristaWay)
          .map((a) => addonNameById.get(a.addonId))
          .filter((name): name is string => name !== undefined)
          .join(", ");
        const relatedNames = p.related
          .map((r) => productRefById.get(r.relatedProductId))
          .filter((ref): ref is string => ref !== undefined)
          .join(", ");
        const priceCell = MenuSheet.formatPricesCell(p.prices);

        return [
          options.includeIds ? p.id : null,
          categoryName,
          p.name.en,
          p.name.ar,
          p.description.en,
          p.description.ar,
          p.isAvailable,
          p.badge ?? "",
          priceCell,
          addonNames,
          baristaNames,
          relatedNames,
          p.image ?? "",
        ];
      }),
    ];

    const signatureRows: Row[] = [
      makeHeader(HEADERS.signatures),
      ...menu.signatures
        .map((s) => productRefById.get(s.productId))
        .filter((ref): ref is string => ref !== undefined)
        .map((ref): Row => [ref]),
    ];

    const pairingRows: Row[] = [
      makeHeader(HEADERS.pairings),
      ...menu.pairings.map((p): Row => {
        const itemsText = p.items
          .map((item) => {
            const ref = productRefById.get(item.productId);
            if (!ref) return null;
            return item.quantity > 1 ? `${ref} x${item.quantity}` : ref;
          })
          .filter((s): s is string => s !== null)
          .join(", ");

        return [
          options.includeIds ? p.id : null,
          p.name.en,
          p.name.ar,
          p.price,
          p.discount,
          p.isAvailable,
          itemsText,
        ];
      }),
    ];

    const popupRows: Row[] = [makeHeader(HEADERS.popup)];
    if (menu.popup) {
      popupRows.push([
        menu.popup.enabled,
        menu.popup.targetUrl ?? "",
        menu.popup.delaySeconds,
        menu.popup.image ?? "",
      ]);
    }

    const sheets: Sheet<FileContent>[] = [
      MenuSheet.buildSheet(
        SHEET_NAMES.categories,
        categoryRows,
        COLUMN_WIDTHS.categories
      ),
      MenuSheet.buildSheet(SHEET_NAMES.addons, addonRows, COLUMN_WIDTHS.addons),
      MenuSheet.buildSheet(
        SHEET_NAMES.products,
        productRows,
        COLUMN_WIDTHS.products
      ),
      MenuSheet.buildSheet(
        SHEET_NAMES.signatures,
        signatureRows,
        COLUMN_WIDTHS.signatures
      ),
      MenuSheet.buildSheet(
        SHEET_NAMES.pairings,
        pairingRows,
        COLUMN_WIDTHS.pairings
      ),
      MenuSheet.buildSheet(SHEET_NAMES.popup, popupRows, COLUMN_WIDTHS.popup),
    ];

    const dir = path.dirname(path.resolve(filePath));
    await mkdir(dir, { recursive: true });
    await writeXlsxFile(sheets).toFile(filePath);
  }

  private static buildSheet(
    name: string,
    data: Row[],
    widths: readonly number[]
  ): Sheet<FileContent> {
    return {
      sheet: name,
      data,
      columns: widths.map((width) => ({ width })),
      stickyRowsCount: 1,
    };
  }

  private static buildProductRefMap(
    products: readonly MenuProductDto[],
    categoryNameById: ReadonlyMap<number, string>
  ): Map<number, string> {
    const nameCounts = new Map<string, number>();
    const catNameCounts = new Map<string, number>();

    for (const p of products) {
      const nameKey = p.name.en.trim().toLowerCase();
      nameCounts.set(nameKey, (nameCounts.get(nameKey) ?? 0) + 1);

      const catName =
        p.categoryId !== null ? (categoryNameById.get(p.categoryId) ?? "") : "";
      const catKey = `${catName.trim().toLowerCase()}::${nameKey}`;
      catNameCounts.set(catKey, (catNameCounts.get(catKey) ?? 0) + 1);
    }

    const refs = new Map<number, string>();
    for (const p of products) {
      const nameKey = p.name.en.trim().toLowerCase();
      if ((nameCounts.get(nameKey) ?? 0) === 1) {
        refs.set(p.id, p.name.en);
        continue;
      }

      const catName =
        p.categoryId !== null ? (categoryNameById.get(p.categoryId) ?? "") : "";
      const catKey = `${catName.trim().toLowerCase()}::${nameKey}`;
      if (catName.length > 0 && (catNameCounts.get(catKey) ?? 0) === 1) {
        refs.set(p.id, `${catName} / ${p.name.en}`);
      } else {
        refs.set(p.id, `#${p.id}`);
      }
    }
    return refs;
  }

  private static formatPricesCell(prices: MenuProductDto["prices"]): Cell {
    if (prices.length === 1 && prices[0].name === null) {
      const single = prices[0];
      if (single.discount === 0) return single.price;
      return `${single.price} | ${single.discount}`;
    }

    const text = prices
      .map((p) => {
        if (p.name === null) {
          return p.discount > 0 ? `${p.price} | ${p.discount}` : `${p.price}`;
        }
        return p.discount > 0
          ? `${p.name.en} | ${p.name.ar} | ${p.price} | ${p.discount}`
          : `${p.name.en} | ${p.name.ar} | ${p.price}`;
      })
      .join("\n");

    return { value: text, type: String, wrap: true };
  }

  private static parseHeaderMap(
    tabName: string,
    headerRow: ReadRow | undefined,
    requiredHeaders: readonly string[],
    issues: string[]
  ): Map<string, number> | null {
    if (!headerRow || headerRow.length === 0) {
      issues.push(`${tabName}: missing header row`);
      return null;
    }

    const map = new Map<string, number>();
    headerRow.forEach((cell, index) => {
      const key = MenuSheet.asText(cell).toLowerCase();
      if (key.length > 0 && !map.has(key)) {
        map.set(key, index);
      }
    });

    let valid = true;
    for (const req of requiredHeaders) {
      if (!map.has(req.toLowerCase())) {
        issues.push(`${tabName}: missing required column "${req}"`);
        valid = false;
      }
    }
    return valid ? map : null;
  }

  private static parseCategories(
    rows: ReadSheetData,
    issues: string[]
  ): SheetCategoryRow[] {
    const cols = MenuSheet.parseHeaderMap(
      SHEET_NAMES.categories,
      rows[0],
      HEADERS.categories,
      issues
    );
    if (!cols) return [];

    const out: SheetCategoryRow[] = [];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (MenuSheet.isEmptyRow(row)) continue;
      const rowNumber = i + 1;
      const ctx = `${SHEET_NAMES.categories} row ${rowNumber}`;

      const id = MenuSheet.parseOptionalId(row[cols.get("id")!], ctx, issues);
      const nameEn = MenuSheet.asText(row[cols.get("nameen")!]);
      const nameAr = MenuSheet.asText(row[cols.get("namear")!]);

      out.push({ rowNumber, id, nameEn, nameAr });
    }
    return out;
  }

  private static parseAddons(
    rows: ReadSheetData | undefined,
    issues: string[]
  ): SheetAddonRow[] {
    if (!rows || rows.length === 0) return [];
    const cols = MenuSheet.parseHeaderMap(
      SHEET_NAMES.addons,
      rows[0],
      HEADERS.addons,
      issues
    );
    if (!cols) return [];

    const out: SheetAddonRow[] = [];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (MenuSheet.isEmptyRow(row)) continue;
      const rowNumber = i + 1;
      const ctx = `${SHEET_NAMES.addons} row ${rowNumber}`;

      const id = MenuSheet.parseOptionalId(row[cols.get("id")!], ctx, issues);
      const nameEn = MenuSheet.asText(row[cols.get("nameen")!]);
      const nameAr = MenuSheet.asText(row[cols.get("namear")!]);
      const price = MenuSheet.parseRequiredInt(
        row[cols.get("price")!],
        "price",
        ctx,
        issues
      );
      const isAvailable = MenuSheet.parseBoolean(
        row[cols.get("isavailable")!],
        true,
        "isAvailable",
        ctx,
        issues
      );

      out.push({ rowNumber, id, nameEn, nameAr, price, isAvailable });
    }
    return out;
  }

  private static parseProducts(
    rows: ReadSheetData,
    issues: string[]
  ): SheetProductRow[] {
    const cols = MenuSheet.parseHeaderMap(
      SHEET_NAMES.products,
      rows[0],
      HEADERS.products,
      issues
    );
    if (!cols) return [];

    const out: SheetProductRow[] = [];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (MenuSheet.isEmptyRow(row)) continue;
      const rowNumber = i + 1;
      const ctx = `${SHEET_NAMES.products} row ${rowNumber}`;

      const id = MenuSheet.parseOptionalId(row[cols.get("id")!], ctx, issues);
      const category = MenuSheet.asText(row[cols.get("category")!]);
      const nameEn = MenuSheet.asText(row[cols.get("nameen")!]);
      const nameAr = MenuSheet.asText(row[cols.get("namear")!]);
      const descriptionEn = MenuSheet.asText(row[cols.get("descriptionen")!]);
      const descriptionAr = MenuSheet.asText(row[cols.get("descriptionar")!]);
      const isAvailable = MenuSheet.parseBoolean(
        row[cols.get("isavailable")!],
        true,
        "isAvailable",
        ctx,
        issues
      );
      const rawBadge = MenuSheet.asText(row[cols.get("badge")!]);
      const badge = rawBadge.length > 0 ? rawBadge : null;
      const prices = MenuSheet.parsePricesCell(
        row[cols.get("prices")!],
        ctx,
        issues
      );
      const addons = MenuSheet.parseCommaList(row[cols.get("addons")!]);
      const baristaWay = MenuSheet.parseCommaList(row[cols.get("baristaway")!]);
      const related = MenuSheet.parseCommaList(row[cols.get("related")!]);
      const image = MenuSheet.asText(row[cols.get("image")!]);

      out.push({
        rowNumber,
        id,
        category,
        nameEn,
        nameAr,
        descriptionEn,
        descriptionAr,
        isAvailable,
        badge,
        prices,
        addons,
        baristaWay,
        related,
        image,
      });
    }
    return out;
  }

  private static parseSignatures(
    rows: ReadSheetData | undefined,
    issues: string[]
  ): SheetSignatureRow[] {
    if (!rows || rows.length === 0) return [];
    const cols = MenuSheet.parseHeaderMap(
      SHEET_NAMES.signatures,
      rows[0],
      HEADERS.signatures,
      issues
    );
    if (!cols) return [];

    const out: SheetSignatureRow[] = [];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (MenuSheet.isEmptyRow(row)) continue;
      const rowNumber = i + 1;
      const product = MenuSheet.asText(row[cols.get("product")!]);
      out.push({ rowNumber, product });
    }
    return out;
  }

  private static parsePairings(
    rows: ReadSheetData | undefined,
    issues: string[]
  ): SheetPairingRow[] {
    if (!rows || rows.length === 0) return [];
    const cols = MenuSheet.parseHeaderMap(
      SHEET_NAMES.pairings,
      rows[0],
      HEADERS.pairings,
      issues
    );
    if (!cols) return [];

    const out: SheetPairingRow[] = [];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (MenuSheet.isEmptyRow(row)) continue;
      const rowNumber = i + 1;
      const ctx = `${SHEET_NAMES.pairings} row ${rowNumber}`;

      const id = MenuSheet.parseOptionalId(row[cols.get("id")!], ctx, issues);
      const nameEn = MenuSheet.asText(row[cols.get("nameen")!]);
      const nameAr = MenuSheet.asText(row[cols.get("namear")!]);
      const price = MenuSheet.parseRequiredInt(
        row[cols.get("price")!],
        "price",
        ctx,
        issues
      );
      const discount = MenuSheet.parseOptionalInt(
        row[cols.get("discount")!],
        0,
        "discount",
        ctx,
        issues
      );
      const isAvailable = MenuSheet.parseBoolean(
        row[cols.get("isavailable")!],
        true,
        "isAvailable",
        ctx,
        issues
      );
      const items = MenuSheet.parsePairingItems(
        row[cols.get("items")!],
        ctx,
        issues
      );

      out.push({
        rowNumber,
        id,
        nameEn,
        nameAr,
        price,
        discount,
        isAvailable,
        items,
      });
    }
    return out;
  }

  private static parsePopup(
    rows: ReadSheetData | undefined,
    issues: string[]
  ): SheetPopupRow | null {
    if (!rows || rows.length === 0) return null;
    const cols = MenuSheet.parseHeaderMap(
      SHEET_NAMES.popup,
      rows[0],
      HEADERS.popup,
      issues
    );
    if (!cols) return null;

    const nonEmpty: { rowNumber: number; row: ReadRow }[] = [];
    for (let i = 1; i < rows.length; i++) {
      if (!MenuSheet.isEmptyRow(rows[i])) {
        nonEmpty.push({ rowNumber: i + 1, row: rows[i] });
      }
    }

    if (nonEmpty.length === 0) return null;
    if (nonEmpty.length > 1) {
      issues.push(
        `${SHEET_NAMES.popup}: expected at most 1 data row, found ${nonEmpty.length}`
      );
      return null;
    }

    const { rowNumber, row } = nonEmpty[0];
    const ctx = `${SHEET_NAMES.popup} row ${rowNumber}`;

    const enabled = MenuSheet.parseBoolean(
      row[cols.get("enabled")!],
      false,
      "enabled",
      ctx,
      issues
    );
    const rawUrl = MenuSheet.asText(row[cols.get("targeturl")!]);
    const targetUrl = rawUrl.length > 0 ? rawUrl : null;
    const delaySeconds = MenuSheet.parseOptionalInt(
      row[cols.get("delayseconds")!],
      1,
      "delaySeconds",
      ctx,
      issues
    );
    const image = MenuSheet.asText(row[cols.get("image")!]);

    return { rowNumber, enabled, targetUrl, delaySeconds, image };
  }

  private static parsePricesCell(
    cell: CellValue | null | undefined,
    ctx: string,
    issues: string[]
  ): SheetProductPrice[] {
    if (typeof cell === "number") {
      if (!Number.isInteger(cell)) {
        issues.push(`${ctx}: prices must be an integer, got "${cell}"`);
        return [];
      }
      return [{ nameEn: null, nameAr: null, price: cell, discount: 0 }];
    }

    const raw = MenuSheet.asText(cell);
    if (raw.length === 0) {
      issues.push(`${ctx}: prices is required`);
      return [];
    }

    const segments = raw
      .split(/\r?\n|;/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    const prices: SheetProductPrice[] = [];
    for (const seg of segments) {
      const parts = seg.split("|").map((p) => p.trim());

      if (parts.length === 1) {
        const price = MenuSheet.parseStrictInt(parts[0]);
        if (price === null) {
          issues.push(`${ctx}: invalid price "${seg}"`);
          continue;
        }
        prices.push({ nameEn: null, nameAr: null, price, discount: 0 });
      } else if (parts.length === 2) {
        const price = MenuSheet.parseStrictInt(parts[0]);
        const discount = MenuSheet.parseStrictInt(parts[1]);
        if (price === null || discount === null) {
          issues.push(`${ctx}: invalid "price | discount" entry "${seg}"`);
          continue;
        }
        prices.push({ nameEn: null, nameAr: null, price, discount });
      } else if (parts.length === 3 || parts.length === 4) {
        const [nameEn, nameAr, rawPrice, rawDiscount] = parts;
        const price = MenuSheet.parseStrictInt(rawPrice);
        const discount =
          rawDiscount !== undefined ? MenuSheet.parseStrictInt(rawDiscount) : 0;
        if (!nameEn || !nameAr || price === null || discount === null) {
          issues.push(
            `${ctx}: invalid "nameEn | nameAr | price [| discount]" entry "${seg}"`
          );
          continue;
        }
        prices.push({ nameEn, nameAr, price, discount });
      } else {
        issues.push(
          `${ctx}: invalid price format "${seg}" (use "price", "price | discount", or "nameEn | nameAr | price [| discount]")`
        );
      }
    }

    return prices;
  }

  private static parsePairingItems(
    cell: CellValue | null | undefined,
    ctx: string,
    issues: string[]
  ): SheetPairingItemRef[] {
    const tokens = MenuSheet.parseCommaList(cell);
    if (tokens.length === 0) {
      issues.push(`${ctx}: items is required`);
      return [];
    }

    const items: SheetPairingItemRef[] = [];
    for (const token of tokens) {
      const match = token.match(/^(.+?)\s+[x×](\d+)$/i);
      if (match) {
        const product = match[1].trim();
        const quantity = Number(match[2]);
        if (!product || !Number.isSafeInteger(quantity) || quantity < 1) {
          issues.push(`${ctx}: invalid pairing item "${token}"`);
          continue;
        }
        items.push({ product, quantity });
      } else {
        items.push({ product: token, quantity: 1 });
      }
    }
    return items;
  }

  private static isEmptyRow(row: ReadRow): boolean {
    return row.every((cell) => MenuSheet.asText(cell).length === 0);
  }

  private static asText(cell: CellValue | null | undefined): string {
    if (cell === null || cell === undefined) return "";
    return String(cell).trim();
  }

  private static parseCommaList(cell: CellValue | null | undefined): string[] {
    const raw = MenuSheet.asText(cell);
    if (raw.length === 0) return [];
    return raw
      .split(/,|\r?\n/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
  }

  private static parseStrictInt(raw: string): number | null {
    if (!/^-?\d+$/.test(raw)) return null;
    const n = Number(raw);
    return Number.isSafeInteger(n) ? n : null;
  }

  private static parseOptionalId(
    cell: CellValue | null | undefined,
    ctx: string,
    issues: string[]
  ): number | undefined {
    const raw = MenuSheet.asText(cell);
    if (raw.length === 0) return undefined;
    const parsed = MenuSheet.parseStrictInt(raw);
    if (parsed === null || parsed < 1) {
      issues.push(`${ctx}: invalid id "${raw}" (must be a positive integer)`);
      return undefined;
    }
    return parsed;
  }

  private static parseRequiredInt(
    cell: CellValue | null | undefined,
    field: string,
    ctx: string,
    issues: string[]
  ): number {
    if (typeof cell === "number") {
      if (!Number.isInteger(cell)) {
        issues.push(`${ctx}: ${field} must be an integer, got "${cell}"`);
        return NaN;
      }
      return cell;
    }
    const raw = MenuSheet.asText(cell);
    if (raw.length === 0) {
      issues.push(`${ctx}: ${field} is required`);
      return NaN;
    }
    const parsed = MenuSheet.parseStrictInt(raw);
    if (parsed === null) {
      issues.push(`${ctx}: ${field} must be an integer, got "${raw}"`);
      return NaN;
    }
    return parsed;
  }

  private static parseOptionalInt(
    cell: CellValue | null | undefined,
    defaultValue: number,
    field: string,
    ctx: string,
    issues: string[]
  ): number {
    if (cell === null || cell === undefined) return defaultValue;
    if (typeof cell === "number") {
      if (!Number.isInteger(cell)) {
        issues.push(`${ctx}: ${field} must be an integer, got "${cell}"`);
        return NaN;
      }
      return cell;
    }
    const raw = MenuSheet.asText(cell);
    if (raw.length === 0) return defaultValue;
    const parsed = MenuSheet.parseStrictInt(raw);
    if (parsed === null) {
      issues.push(`${ctx}: ${field} must be an integer, got "${raw}"`);
      return NaN;
    }
    return parsed;
  }

  private static parseBoolean(
    cell: CellValue | null | undefined,
    defaultValue: boolean,
    field: string,
    ctx: string,
    issues: string[]
  ): boolean {
    if (cell === null || cell === undefined) return defaultValue;
    if (typeof cell === "boolean") return cell;
    if (typeof cell === "number") {
      if (cell === 1) return true;
      if (cell === 0) return false;
      issues.push(`${ctx}: invalid boolean for ${field} "${cell}"`);
      return defaultValue;
    }
    const raw = MenuSheet.asText(cell).toLowerCase();
    if (raw.length === 0) return defaultValue;
    if (raw === "true" || raw === "yes" || raw === "1") return true;
    if (raw === "false" || raw === "no" || raw === "0") return false;
    issues.push(`${ctx}: invalid boolean for ${field} "${cell}"`);
    return defaultValue;
  }
}
