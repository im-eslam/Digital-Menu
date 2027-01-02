import { mkdir } from "node:fs/promises";
import path from "node:path";
import {
  Workbook,
  type BorderStyle,
  type CellValue,
  type DataValidation,
  type Worksheet,
} from "@cj-tech-master/excelts";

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
  readonly image: string;
}

export interface SheetProductPriceRow {
  readonly rowNumber: number;
  readonly product: string;
  readonly nameEn: string | null;
  readonly nameAr: string | null;
  readonly price: number;
  readonly discount: number;
}

export interface SheetProductAddonRow {
  readonly rowNumber: number;
  readonly product: string;
  readonly addon: string;
  readonly isBaristaWay: boolean;
}

export interface SheetProductRelatedRow {
  readonly rowNumber: number;
  readonly product: string;
  readonly relatedProduct: string;
}

export interface SheetSignatureRow {
  readonly rowNumber: number;
  readonly product: string;
}

export interface SheetPairingRow {
  readonly rowNumber: number;
  readonly id?: number;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly price: number;
  readonly discount: number;
  readonly isAvailable: boolean;
}

export interface SheetPairingItemRow {
  readonly rowNumber: number;
  readonly pairing: string;
  readonly product: string;
  readonly quantity: number;
}

export interface SheetPopupRow {
  readonly rowNumber: number;
  readonly enabled: boolean;
  readonly targetUrl: string | null;
  readonly delaySeconds: number;
  readonly image: string;
}

export interface MenuSheetData {
  readonly categories: readonly SheetCategoryRow[];
  readonly addons: readonly SheetAddonRow[];
  readonly products: readonly SheetProductRow[];
  readonly productPrices: readonly SheetProductPriceRow[];
  readonly productAddons: readonly SheetProductAddonRow[];
  readonly productRelated: readonly SheetProductRelatedRow[];
  readonly signatures: readonly SheetSignatureRow[];
  readonly pairings: readonly SheetPairingRow[];
  readonly pairingItems: readonly SheetPairingItemRow[];
  readonly popup: SheetPopupRow | null;
}

export const EMPTY_MENU_SHEET_DATA: MenuSheetData = {
  categories: [],
  addons: [],
  products: [],
  productPrices: [],
  productAddons: [],
  productRelated: [],
  signatures: [],
  pairings: [],
  pairingItems: [],
  popup: null,
};

export class MenuSheetError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(issues.join("\n"));
    this.name = "MenuSheetError";
    this.issues = issues;
  }
}

export const SHEET_NAMES = {
  categories: "Categories",
  addons: "Addons",
  products: "Products",
  productPrices: "ProductPrices",
  productAddons: "ProductAddons",
  productRelated: "ProductRelated",
  signatures: "Signatures",
  pairings: "Pairings",
  pairingItems: "PairingItems",
  popup: "Popup",
} as const;

const THEME = {
  catalog: "FF0F4C5C",
  product: "FF1D4E89",
  marketing: "FF9A3412",
  headerText: "FFFFFFFF",
  idFill: "FFF3F4F6",
  idText: "FF9CA3AF",
  zebraFill: "FFF8FAFC",
  whiteFill: "FFFFFFFF",
  border: "FFE2E8F0",
  headerBorder: "FFCBD5E1",
  bodyText: "FF0F172A",
} as const;

const TEMPLATE_INPUT_ROWS = 50;
const VALIDATION_MAX_ROW = 500;
const BORDER_THIN: { style: BorderStyle; color: { argb: string } } = {
  style: "thin",
  color: { argb: THEME.border },
};

type ColumnKind = "id" | "text" | "rtl" | "int" | "checkbox" | "enum" | "url";

interface ColumnSpec {
  readonly header: string;
  readonly key: string;
  readonly width: number;
  readonly kind: ColumnKind;
  readonly checkboxDefault?: boolean;
  readonly dropdown?: {
    readonly formula: string;
    readonly strict?: boolean;
  };
}

interface TabSpec {
  readonly name: string;
  readonly accent: string;
  readonly singleRow?: boolean;
  readonly columns: readonly ColumnSpec[];
}

const TAB_SPECS: Record<keyof typeof SHEET_NAMES, TabSpec> = {
  categories: {
    name: SHEET_NAMES.categories,
    accent: THEME.catalog,
    columns: [
      { header: "id", key: "id", width: 10, kind: "id" },
      { header: "nameEn", key: "nameEn", width: 28, kind: "text" },
      { header: "nameAr", key: "nameAr", width: 28, kind: "rtl" },
    ],
  },
  addons: {
    name: SHEET_NAMES.addons,
    accent: THEME.catalog,
    columns: [
      { header: "id", key: "id", width: 10, kind: "id" },
      { header: "nameEn", key: "nameEn", width: 26, kind: "text" },
      { header: "nameAr", key: "nameAr", width: 26, kind: "rtl" },
      { header: "price", key: "price", width: 14, kind: "int" },
      {
        header: "isAvailable",
        key: "isAvailable",
        width: 14,
        kind: "checkbox",
        checkboxDefault: true,
      },
    ],
  },
  products: {
    name: SHEET_NAMES.products,
    accent: THEME.product,
    columns: [
      { header: "id", key: "id", width: 10, kind: "id" },
      {
        header: "category",
        key: "category",
        width: 24,
        kind: "text",
        dropdown: {
          formula: `${SHEET_NAMES.categories}!$B$2:$B$${VALIDATION_MAX_ROW}`,
        },
      },
      { header: "nameEn", key: "nameEn", width: 26, kind: "text" },
      { header: "nameAr", key: "nameAr", width: 26, kind: "rtl" },
      {
        header: "descriptionEn",
        key: "descriptionEn",
        width: 38,
        kind: "text",
      },
      { header: "descriptionAr", key: "descriptionAr", width: 38, kind: "rtl" },
      {
        header: "isAvailable",
        key: "isAvailable",
        width: 14,
        kind: "checkbox",
        checkboxDefault: true,
      },
      {
        header: "badge",
        key: "badge",
        width: 14,
        kind: "enum",
        dropdown: { formula: '"new,top"', strict: true },
      },
      { header: "image", key: "image", width: 42, kind: "url" },
    ],
  },
  productPrices: {
    name: SHEET_NAMES.productPrices,
    accent: THEME.product,
    columns: [
      {
        header: "product",
        key: "product",
        width: 28,
        kind: "text",
        dropdown: {
          formula: `${SHEET_NAMES.products}!$C$2:$C$${VALIDATION_MAX_ROW}`,
        },
      },
      { header: "nameEn", key: "nameEn", width: 22, kind: "text" },
      { header: "nameAr", key: "nameAr", width: 22, kind: "rtl" },
      { header: "price", key: "price", width: 14, kind: "int" },
      { header: "discount", key: "discount", width: 14, kind: "int" },
    ],
  },
  productAddons: {
    name: SHEET_NAMES.productAddons,
    accent: THEME.product,
    columns: [
      {
        header: "product",
        key: "product",
        width: 28,
        kind: "text",
        dropdown: {
          formula: `${SHEET_NAMES.products}!$C$2:$C$${VALIDATION_MAX_ROW}`,
        },
      },
      {
        header: "addon",
        key: "addon",
        width: 26,
        kind: "text",
        dropdown: {
          formula: `${SHEET_NAMES.addons}!$B$2:$B$${VALIDATION_MAX_ROW}`,
        },
      },
      {
        header: "isBaristaWay",
        key: "isBaristaWay",
        width: 16,
        kind: "checkbox",
        checkboxDefault: false,
      },
    ],
  },
  productRelated: {
    name: SHEET_NAMES.productRelated,
    accent: THEME.product,
    columns: [
      {
        header: "product",
        key: "product",
        width: 28,
        kind: "text",
        dropdown: {
          formula: `${SHEET_NAMES.products}!$C$2:$C$${VALIDATION_MAX_ROW}`,
        },
      },
      {
        header: "relatedProduct",
        key: "relatedProduct",
        width: 28,
        kind: "text",
        dropdown: {
          formula: `${SHEET_NAMES.products}!$C$2:$C$${VALIDATION_MAX_ROW}`,
        },
      },
    ],
  },
  signatures: {
    name: SHEET_NAMES.signatures,
    accent: THEME.marketing,
    columns: [
      {
        header: "product",
        key: "product",
        width: 30,
        kind: "text",
        dropdown: {
          formula: `${SHEET_NAMES.products}!$C$2:$C$${VALIDATION_MAX_ROW}`,
        },
      },
    ],
  },
  pairings: {
    name: SHEET_NAMES.pairings,
    accent: THEME.marketing,
    columns: [
      { header: "id", key: "id", width: 10, kind: "id" },
      { header: "nameEn", key: "nameEn", width: 26, kind: "text" },
      { header: "nameAr", key: "nameAr", width: 26, kind: "rtl" },
      { header: "price", key: "price", width: 14, kind: "int" },
      { header: "discount", key: "discount", width: 14, kind: "int" },
      {
        header: "isAvailable",
        key: "isAvailable",
        width: 14,
        kind: "checkbox",
        checkboxDefault: true,
      },
    ],
  },
  pairingItems: {
    name: SHEET_NAMES.pairingItems,
    accent: THEME.marketing,
    columns: [
      {
        header: "pairing",
        key: "pairing",
        width: 28,
        kind: "text",
        dropdown: {
          formula: `${SHEET_NAMES.pairings}!$B$2:$B$${VALIDATION_MAX_ROW}`,
        },
      },
      {
        header: "product",
        key: "product",
        width: 28,
        kind: "text",
        dropdown: {
          formula: `${SHEET_NAMES.products}!$C$2:$C$${VALIDATION_MAX_ROW}`,
        },
      },
      { header: "quantity", key: "quantity", width: 14, kind: "int" },
    ],
  },
  popup: {
    name: SHEET_NAMES.popup,
    accent: THEME.marketing,
    singleRow: true,
    columns: [
      {
        header: "enabled",
        key: "enabled",
        width: 14,
        kind: "checkbox",
        checkboxDefault: false,
      },
      { header: "targetUrl", key: "targetUrl", width: 44, kind: "url" },
      { header: "delaySeconds", key: "delaySeconds", width: 16, kind: "int" },
      { header: "image", key: "image", width: 44, kind: "url" },
    ],
  },
};

export class MenuWorkbook {
  static async writeTemplate(filePath: string): Promise<void> {
    await MenuWorkbook.write(EMPTY_MENU_SHEET_DATA, filePath);
  }

  static async write(data: MenuSheetData, filePath: string): Promise<void> {
    const workbook = new Workbook();
    workbook.creator = "Digital Menu CLI";

    MenuWorkbook.populateTab(
      workbook,
      TAB_SPECS.categories,
      data.categories.map((r) => ({
        id: r.id ?? null,
        nameEn: r.nameEn,
        nameAr: r.nameAr,
      }))
    );

    MenuWorkbook.populateTab(
      workbook,
      TAB_SPECS.addons,
      data.addons.map((r) => ({
        id: r.id ?? null,
        nameEn: r.nameEn,
        nameAr: r.nameAr,
        price: r.price,
        isAvailable: { checkbox: r.isAvailable },
      }))
    );

    MenuWorkbook.populateTab(
      workbook,
      TAB_SPECS.products,
      data.products.map((r) => ({
        id: r.id ?? null,
        category: r.category,
        nameEn: r.nameEn,
        nameAr: r.nameAr,
        descriptionEn: r.descriptionEn,
        descriptionAr: r.descriptionAr,
        isAvailable: { checkbox: r.isAvailable },
        badge: r.badge ?? "",
        image: r.image,
      }))
    );

    MenuWorkbook.populateTab(
      workbook,
      TAB_SPECS.productPrices,
      data.productPrices.map((r) => ({
        product: r.product,
        nameEn: r.nameEn ?? "",
        nameAr: r.nameAr ?? "",
        price: r.price,
        discount: r.discount,
      }))
    );

    MenuWorkbook.populateTab(
      workbook,
      TAB_SPECS.productAddons,
      data.productAddons.map((r) => ({
        product: r.product,
        addon: r.addon,
        isBaristaWay: { checkbox: r.isBaristaWay },
      }))
    );

    MenuWorkbook.populateTab(
      workbook,
      TAB_SPECS.productRelated,
      data.productRelated.map((r) => ({
        product: r.product,
        relatedProduct: r.relatedProduct,
      }))
    );

    MenuWorkbook.populateTab(
      workbook,
      TAB_SPECS.signatures,
      data.signatures.map((r) => ({
        product: r.product,
      }))
    );

    MenuWorkbook.populateTab(
      workbook,
      TAB_SPECS.pairings,
      data.pairings.map((r) => ({
        id: r.id ?? null,
        nameEn: r.nameEn,
        nameAr: r.nameAr,
        price: r.price,
        discount: r.discount,
        isAvailable: { checkbox: r.isAvailable },
      }))
    );

    MenuWorkbook.populateTab(
      workbook,
      TAB_SPECS.pairingItems,
      data.pairingItems.map((r) => ({
        pairing: r.pairing,
        product: r.product,
        quantity: r.quantity,
      }))
    );

    MenuWorkbook.populateTab(
      workbook,
      TAB_SPECS.popup,
      data.popup
        ? [
            {
              enabled: { checkbox: data.popup.enabled },
              targetUrl: data.popup.targetUrl ?? "",
              delaySeconds: data.popup.delaySeconds,
              image: data.popup.image,
            },
          ]
        : []
    );

    const dir = path.dirname(path.resolve(filePath));
    await mkdir(dir, { recursive: true });
    await workbook.xlsx.writeFile(filePath);
  }

  static async read(filePath: string): Promise<MenuSheetData> {
    const workbook = new Workbook();
    await workbook.xlsx.readFile(filePath);

    const byName = new Map<string, Worksheet>();
    workbook.eachSheet((ws) => {
      byName.set(ws.name.trim().toLowerCase(), ws);
    });

    const issues: string[] = [];
    const reqTabs: (keyof typeof SHEET_NAMES)[] = [
      "categories",
      "products",
      "productPrices",
    ];
    for (const key of reqTabs) {
      if (!byName.has(SHEET_NAMES[key].toLowerCase())) {
        issues.push(`Missing required tab "${SHEET_NAMES[key]}"`);
      }
    }
    if (issues.length > 0) {
      throw new MenuSheetError(issues);
    }

    const getSheet = (key: keyof typeof SHEET_NAMES) =>
      byName.get(SHEET_NAMES[key].toLowerCase());

    const categories = MenuWorkbook.readCategories(
      getSheet("categories")!,
      issues
    );
    const addons = MenuWorkbook.readAddons(getSheet("addons"), issues);
    const products = MenuWorkbook.readProducts(getSheet("products")!, issues);
    const productPrices = MenuWorkbook.readProductPrices(
      getSheet("productPrices")!,
      issues
    );
    const productAddons = MenuWorkbook.readProductAddons(
      getSheet("productAddons"),
      issues
    );
    const productRelated = MenuWorkbook.readProductRelated(
      getSheet("productRelated"),
      issues
    );
    const signatures = MenuWorkbook.readSignatures(
      getSheet("signatures"),
      issues
    );
    const pairings = MenuWorkbook.readPairings(getSheet("pairings"), issues);
    const pairingItems = MenuWorkbook.readPairingItems(
      getSheet("pairingItems"),
      issues
    );
    const popup = MenuWorkbook.readPopup(getSheet("popup"), issues);

    if (issues.length > 0) {
      throw new MenuSheetError(issues);
    }

    return {
      categories,
      addons,
      products,
      productPrices,
      productAddons,
      productRelated,
      signatures,
      pairings,
      pairingItems,
      popup,
    };
  }

  private static populateTab(
    workbook: Workbook,
    spec: TabSpec,
    rows: readonly Record<string, CellValue>[]
  ): void {
    const ws = workbook.addWorksheet(spec.name, {
      properties: {
        tabColor: { argb: spec.accent },
        defaultRowHeight: 22,
      },
      views: [{ state: "frozen", ySplit: 1 }],
    });

    ws.columns = spec.columns.map((col) => ({
      header: col.header,
      key: col.key,
      width: col.width,
      hidden: col.kind === "id",
    }));

    // Style header row
    const headerRow = ws.getRow(1);
    headerRow.height = 28;
    spec.columns.forEach((col, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.font = {
        name: "Calibri",
        size: 11,
        bold: true,
        color: { argb: col.kind === "id" ? THEME.idText : THEME.headerText },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: col.kind === "id" ? THEME.idFill : spec.accent },
      };
      cell.alignment = {
        vertical: "middle",
        horizontal:
          col.kind === "checkbox" || col.kind === "enum" || col.kind === "id"
            ? "center"
            : col.kind === "rtl"
              ? "right"
              : "left",
      };
      cell.border = {
        top: BORDER_THIN,
        left: BORDER_THIN,
        right: BORDER_THIN,
        bottom: { style: "medium", color: { argb: THEME.headerBorder } },
      };
    });

    if (!spec.singleRow) {
      ws.autoFilter = {
        from: { row: 1, col: 1 },
        to: { row: 1, col: spec.columns.length },
      };
    }

    // Add real rows
    for (const rowData of rows) {
      ws.addRow(rowData);
    }

    // Add styled blank input rows ready for editing (with pre-wired checkboxes)
    const targetDataRows = spec.singleRow
      ? 1
      : Math.max(rows.length + 20, TEMPLATE_INPUT_ROWS);
    for (let r = rows.length + 1; r <= targetDataRows; r++) {
      const blank: Record<string, CellValue> = {};
      for (const col of spec.columns) {
        if (col.kind === "checkbox") {
          blank[col.key] = { checkbox: col.checkboxDefault ?? false };
        }
      }
      ws.addRow(blank);
    }

    // Style all data rows (actual + blank template rows)
    for (let rowNum = 2; rowNum <= targetDataRows + 1; rowNum++) {
      const row = ws.getRow(rowNum);
      row.height = 22;
      const rowBg = rowNum % 2 === 0 ? THEME.whiteFill : THEME.zebraFill;

      spec.columns.forEach((col, i) => {
        const cell = row.getCell(i + 1);
        const isId = col.kind === "id";

        cell.font = {
          name: "Calibri",
          size: 11,
          italic: isId,
          color: { argb: isId ? THEME.idText : THEME.bodyText },
        };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: isId ? THEME.idFill : rowBg },
        };
        cell.border = {
          top: BORDER_THIN,
          bottom: BORDER_THIN,
          left: BORDER_THIN,
          right: BORDER_THIN,
        };

        if (col.kind === "rtl") {
          cell.alignment = {
            vertical: "middle",
            horizontal: "right",
            readingOrder: "rtl",
            wrapText: col.width >= 34,
          };
        } else if (
          col.kind === "checkbox" ||
          col.kind === "enum" ||
          col.kind === "id"
        ) {
          cell.alignment = { vertical: "middle", horizontal: "center" };
        } else if (col.kind === "int") {
          cell.alignment = { vertical: "middle", horizontal: "right" };
          cell.numFmt = "#,##0";
        } else {
          cell.alignment = {
            vertical: "middle",
            horizontal: "left",
            wrapText: col.width >= 34,
          };
        }
      });
    }

    // Attach dropdown data validations across rows 2..VALIDATION_MAX_ROW (or row 2 for Popup)
    const maxRow = spec.singleRow
      ? 2
      : Math.max(VALIDATION_MAX_ROW, rows.length + 50);
    spec.columns.forEach((col, i) => {
      if (!col.dropdown) return;
      const colLetter = MenuWorkbook.columnLetter(i + 1);
      const range = spec.singleRow
        ? `${colLetter}2`
        : `${colLetter}2:${colLetter}${maxRow}`;
      const validation: DataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [col.dropdown.formula],
        showErrorMessage: Boolean(col.dropdown.strict),
      };
      ws.dataValidations.add(range, validation);
    });
  }

  private static readHeaderMap(
    ws: Worksheet,
    spec: TabSpec,
    issues: string[]
  ): Map<string, number> | null {
    const headerRow = ws.getRow(1);
    const map = new Map<string, number>();
    headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const key = MenuWorkbook.asText(cell.value).toLowerCase();
      if (key.length > 0 && !map.has(key)) {
        map.set(key, colNumber);
      }
    });

    if (map.size === 0) {
      issues.push(`${spec.name}: missing header row`);
      return null;
    }

    let ok = true;
    for (const col of spec.columns) {
      if (!map.has(col.header.toLowerCase())) {
        issues.push(`${spec.name}: missing required column "${col.header}"`);
        ok = false;
      }
    }
    return ok ? map : null;
  }

  private static isBlankDataRow(
    ws: Worksheet,
    rowNum: number,
    cols: ReadonlyMap<string, number>,
    nonCheckboxKeys: readonly string[]
  ): boolean {
    const row = ws.getRow(rowNum);
    return nonCheckboxKeys.every(
      (key) =>
        MenuWorkbook.asText(row.getCell(cols.get(key)!).value).length === 0
    );
  }

  private static readCategories(
    ws: Worksheet,
    issues: string[]
  ): SheetCategoryRow[] {
    const cols = MenuWorkbook.readHeaderMap(ws, TAB_SPECS.categories, issues);
    if (!cols) return [];

    const out: SheetCategoryRow[] = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      if (
        MenuWorkbook.isBlankDataRow(ws, r, cols, ["id", "nameen", "namear"])
      ) {
        continue;
      }
      const row = ws.getRow(r);
      const ctx = `${SHEET_NAMES.categories} row ${r}`;
      const id = MenuWorkbook.parseOptionalId(
        row.getCell(cols.get("id")!).value,
        ctx,
        issues
      );
      const nameEn = MenuWorkbook.asText(
        row.getCell(cols.get("nameen")!).value
      );
      const nameAr = MenuWorkbook.asText(
        row.getCell(cols.get("namear")!).value
      );
      out.push({ rowNumber: r, id, nameEn, nameAr });
    }
    return out;
  }

  private static readAddons(
    ws: Worksheet | undefined,
    issues: string[]
  ): SheetAddonRow[] {
    if (!ws) return [];
    const cols = MenuWorkbook.readHeaderMap(ws, TAB_SPECS.addons, issues);
    if (!cols) return [];

    const out: SheetAddonRow[] = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      if (
        MenuWorkbook.isBlankDataRow(ws, r, cols, [
          "id",
          "nameen",
          "namear",
          "price",
        ])
      ) {
        continue;
      }
      const row = ws.getRow(r);
      const ctx = `${SHEET_NAMES.addons} row ${r}`;
      const id = MenuWorkbook.parseOptionalId(
        row.getCell(cols.get("id")!).value,
        ctx,
        issues
      );
      const nameEn = MenuWorkbook.asText(
        row.getCell(cols.get("nameen")!).value
      );
      const nameAr = MenuWorkbook.asText(
        row.getCell(cols.get("namear")!).value
      );
      const price = MenuWorkbook.parseRequiredInt(
        row.getCell(cols.get("price")!).value,
        "price",
        ctx,
        issues
      );
      const isAvailable = MenuWorkbook.parseBoolean(
        row.getCell(cols.get("isavailable")!).value,
        true,
        "isAvailable",
        ctx,
        issues
      );
      out.push({ rowNumber: r, id, nameEn, nameAr, price, isAvailable });
    }
    return out;
  }

  private static readProducts(
    ws: Worksheet,
    issues: string[]
  ): SheetProductRow[] {
    const cols = MenuWorkbook.readHeaderMap(ws, TAB_SPECS.products, issues);
    if (!cols) return [];

    const out: SheetProductRow[] = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      if (
        MenuWorkbook.isBlankDataRow(ws, r, cols, [
          "id",
          "category",
          "nameen",
          "namear",
          "descriptionen",
          "descriptionar",
          "badge",
          "image",
        ])
      ) {
        continue;
      }
      const row = ws.getRow(r);
      const ctx = `${SHEET_NAMES.products} row ${r}`;
      const id = MenuWorkbook.parseOptionalId(
        row.getCell(cols.get("id")!).value,
        ctx,
        issues
      );
      const category = MenuWorkbook.asText(
        row.getCell(cols.get("category")!).value
      );
      const nameEn = MenuWorkbook.asText(
        row.getCell(cols.get("nameen")!).value
      );
      const nameAr = MenuWorkbook.asText(
        row.getCell(cols.get("namear")!).value
      );
      const descriptionEn = MenuWorkbook.asText(
        row.getCell(cols.get("descriptionen")!).value
      );
      const descriptionAr = MenuWorkbook.asText(
        row.getCell(cols.get("descriptionar")!).value
      );
      const isAvailable = MenuWorkbook.parseBoolean(
        row.getCell(cols.get("isavailable")!).value,
        true,
        "isAvailable",
        ctx,
        issues
      );
      const rawBadge = MenuWorkbook.asText(
        row.getCell(cols.get("badge")!).value
      );
      const badge = rawBadge.length > 0 ? rawBadge : null;
      const image = MenuWorkbook.asText(row.getCell(cols.get("image")!).value);

      out.push({
        rowNumber: r,
        id,
        category,
        nameEn,
        nameAr,
        descriptionEn,
        descriptionAr,
        isAvailable,
        badge,
        image,
      });
    }
    return out;
  }

  private static readProductPrices(
    ws: Worksheet,
    issues: string[]
  ): SheetProductPriceRow[] {
    const cols = MenuWorkbook.readHeaderMap(
      ws,
      TAB_SPECS.productPrices,
      issues
    );
    if (!cols) return [];

    const out: SheetProductPriceRow[] = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      if (
        MenuWorkbook.isBlankDataRow(ws, r, cols, [
          "product",
          "nameen",
          "namear",
          "price",
          "discount",
        ])
      ) {
        continue;
      }
      const row = ws.getRow(r);
      const ctx = `${SHEET_NAMES.productPrices} row ${r}`;
      const product = MenuWorkbook.asText(
        row.getCell(cols.get("product")!).value
      );
      const rawEn = MenuWorkbook.asText(row.getCell(cols.get("nameen")!).value);
      const rawAr = MenuWorkbook.asText(row.getCell(cols.get("namear")!).value);
      const price = MenuWorkbook.parseRequiredInt(
        row.getCell(cols.get("price")!).value,
        "price",
        ctx,
        issues
      );
      const discount = MenuWorkbook.parseOptionalInt(
        row.getCell(cols.get("discount")!).value,
        0,
        "discount",
        ctx,
        issues
      );
      out.push({
        rowNumber: r,
        product,
        nameEn: rawEn.length > 0 ? rawEn : null,
        nameAr: rawAr.length > 0 ? rawAr : null,
        price,
        discount,
      });
    }
    return out;
  }

  private static readProductAddons(
    ws: Worksheet | undefined,
    issues: string[]
  ): SheetProductAddonRow[] {
    if (!ws) return [];
    const cols = MenuWorkbook.readHeaderMap(
      ws,
      TAB_SPECS.productAddons,
      issues
    );
    if (!cols) return [];

    const out: SheetProductAddonRow[] = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      if (MenuWorkbook.isBlankDataRow(ws, r, cols, ["product", "addon"])) {
        continue;
      }
      const row = ws.getRow(r);
      const ctx = `${SHEET_NAMES.productAddons} row ${r}`;
      const product = MenuWorkbook.asText(
        row.getCell(cols.get("product")!).value
      );
      const addon = MenuWorkbook.asText(row.getCell(cols.get("addon")!).value);
      const isBaristaWay = MenuWorkbook.parseBoolean(
        row.getCell(cols.get("isbaristaway")!).value,
        false,
        "isBaristaWay",
        ctx,
        issues
      );
      out.push({ rowNumber: r, product, addon, isBaristaWay });
    }
    return out;
  }

  private static readProductRelated(
    ws: Worksheet | undefined,
    issues: string[]
  ): SheetProductRelatedRow[] {
    if (!ws) return [];
    const cols = MenuWorkbook.readHeaderMap(
      ws,
      TAB_SPECS.productRelated,
      issues
    );
    if (!cols) return [];

    const out: SheetProductRelatedRow[] = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      if (
        MenuWorkbook.isBlankDataRow(ws, r, cols, ["product", "relatedproduct"])
      ) {
        continue;
      }
      const row = ws.getRow(r);
      const product = MenuWorkbook.asText(
        row.getCell(cols.get("product")!).value
      );
      const relatedProduct = MenuWorkbook.asText(
        row.getCell(cols.get("relatedproduct")!).value
      );
      out.push({ rowNumber: r, product, relatedProduct });
    }
    return out;
  }

  private static readSignatures(
    ws: Worksheet | undefined,
    issues: string[]
  ): SheetSignatureRow[] {
    if (!ws) return [];
    const cols = MenuWorkbook.readHeaderMap(ws, TAB_SPECS.signatures, issues);
    if (!cols) return [];

    const out: SheetSignatureRow[] = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      if (MenuWorkbook.isBlankDataRow(ws, r, cols, ["product"])) continue;
      const product = MenuWorkbook.asText(
        ws.getRow(r).getCell(cols.get("product")!).value
      );
      out.push({ rowNumber: r, product });
    }
    return out;
  }

  private static readPairings(
    ws: Worksheet | undefined,
    issues: string[]
  ): SheetPairingRow[] {
    if (!ws) return [];
    const cols = MenuWorkbook.readHeaderMap(ws, TAB_SPECS.pairings, issues);
    if (!cols) return [];

    const out: SheetPairingRow[] = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      if (
        MenuWorkbook.isBlankDataRow(ws, r, cols, [
          "id",
          "nameen",
          "namear",
          "price",
          "discount",
        ])
      ) {
        continue;
      }
      const row = ws.getRow(r);
      const ctx = `${SHEET_NAMES.pairings} row ${r}`;
      const id = MenuWorkbook.parseOptionalId(
        row.getCell(cols.get("id")!).value,
        ctx,
        issues
      );
      const nameEn = MenuWorkbook.asText(
        row.getCell(cols.get("nameen")!).value
      );
      const nameAr = MenuWorkbook.asText(
        row.getCell(cols.get("namear")!).value
      );
      const price = MenuWorkbook.parseRequiredInt(
        row.getCell(cols.get("price")!).value,
        "price",
        ctx,
        issues
      );
      const discount = MenuWorkbook.parseOptionalInt(
        row.getCell(cols.get("discount")!).value,
        0,
        "discount",
        ctx,
        issues
      );
      const isAvailable = MenuWorkbook.parseBoolean(
        row.getCell(cols.get("isavailable")!).value,
        true,
        "isAvailable",
        ctx,
        issues
      );
      out.push({
        rowNumber: r,
        id,
        nameEn,
        nameAr,
        price,
        discount,
        isAvailable,
      });
    }
    return out;
  }

  private static readPairingItems(
    ws: Worksheet | undefined,
    issues: string[]
  ): SheetPairingItemRow[] {
    if (!ws) return [];
    const cols = MenuWorkbook.readHeaderMap(ws, TAB_SPECS.pairingItems, issues);
    if (!cols) return [];

    const out: SheetPairingItemRow[] = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      if (
        MenuWorkbook.isBlankDataRow(ws, r, cols, [
          "pairing",
          "product",
          "quantity",
        ])
      ) {
        continue;
      }
      const row = ws.getRow(r);
      const ctx = `${SHEET_NAMES.pairingItems} row ${r}`;
      const pairing = MenuWorkbook.asText(
        row.getCell(cols.get("pairing")!).value
      );
      const product = MenuWorkbook.asText(
        row.getCell(cols.get("product")!).value
      );
      const quantity = MenuWorkbook.parseOptionalInt(
        row.getCell(cols.get("quantity")!).value,
        1,
        "quantity",
        ctx,
        issues
      );
      out.push({ rowNumber: r, pairing, product, quantity });
    }
    return out;
  }

  private static readPopup(
    ws: Worksheet | undefined,
    issues: string[]
  ): SheetPopupRow | null {
    if (!ws) return null;
    const cols = MenuWorkbook.readHeaderMap(ws, TAB_SPECS.popup, issues);
    if (!cols) return null;

    const activeRows: number[] = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const enabledVal = MenuWorkbook.unwrapCell(
        row.getCell(cols.get("enabled")!).value
      );
      const hasNonBool = !MenuWorkbook.isBlankDataRow(ws, r, cols, [
        "targeturl",
        "delayseconds",
        "image",
      ]);
      if (hasNonBool || enabledVal === true) {
        activeRows.push(r);
      }
    }

    if (activeRows.length === 0) return null;
    if (activeRows.length > 1) {
      issues.push(
        `${SHEET_NAMES.popup}: expected at most 1 data row, found ${activeRows.length}`
      );
      return null;
    }

    const r = activeRows[0];
    const row = ws.getRow(r);
    const ctx = `${SHEET_NAMES.popup} row ${r}`;
    const enabled = MenuWorkbook.parseBoolean(
      row.getCell(cols.get("enabled")!).value,
      false,
      "enabled",
      ctx,
      issues
    );
    const rawUrl = MenuWorkbook.asText(
      row.getCell(cols.get("targeturl")!).value
    );
    const delaySeconds = MenuWorkbook.parseOptionalInt(
      row.getCell(cols.get("delayseconds")!).value,
      1,
      "delaySeconds",
      ctx,
      issues
    );
    const image = MenuWorkbook.asText(row.getCell(cols.get("image")!).value);

    return {
      rowNumber: r,
      enabled,
      targetUrl: rawUrl.length > 0 ? rawUrl : null,
      delaySeconds,
      image,
    };
  }

  private static unwrapCell(value: CellValue): unknown {
    if (value === null || value === undefined) return null;
    if (typeof value === "object") {
      if ("checkbox" in value) return value.checkbox;
      if ("richText" in value && Array.isArray(value.richText)) {
        return value.richText.map((run) => run.text).join("");
      }
      if ("hyperlink" in value) {
        return value.text || value.hyperlink;
      }
      if ("result" in value) return value.result ?? null;
    }
    return value;
  }

  private static asText(value: CellValue): string {
    const raw = MenuWorkbook.unwrapCell(value);
    if (raw === null || raw === undefined) return "";
    return String(raw).trim();
  }

  private static parseStrictInt(raw: string): number | null {
    if (!/^-?\d+$/.test(raw)) return null;
    const n = Number(raw);
    return Number.isSafeInteger(n) ? n : null;
  }

  private static parseOptionalId(
    value: CellValue,
    ctx: string,
    issues: string[]
  ): number | undefined {
    const raw = MenuWorkbook.asText(value);
    if (raw.length === 0) return undefined;
    const parsed = MenuWorkbook.parseStrictInt(raw);
    if (parsed === null || parsed < 1) {
      issues.push(`${ctx}: invalid id "${raw}" (must be a positive integer)`);
      return undefined;
    }
    return parsed;
  }

  private static parseRequiredInt(
    value: CellValue,
    field: string,
    ctx: string,
    issues: string[]
  ): number {
    const raw = MenuWorkbook.unwrapCell(value);
    if (typeof raw === "number") {
      if (!Number.isInteger(raw)) {
        issues.push(`${ctx}: ${field} must be an integer, got "${raw}"`);
        return NaN;
      }
      return raw;
    }
    const text = MenuWorkbook.asText(value);
    if (text.length === 0) {
      issues.push(`${ctx}: ${field} is required`);
      return NaN;
    }
    const parsed = MenuWorkbook.parseStrictInt(text);
    if (parsed === null) {
      issues.push(`${ctx}: ${field} must be an integer, got "${text}"`);
      return NaN;
    }
    return parsed;
  }

  private static parseOptionalInt(
    value: CellValue,
    defaultValue: number,
    field: string,
    ctx: string,
    issues: string[]
  ): number {
    const raw = MenuWorkbook.unwrapCell(value);
    if (raw === null || raw === undefined) return defaultValue;
    if (typeof raw === "number") {
      if (!Number.isInteger(raw)) {
        issues.push(`${ctx}: ${field} must be an integer, got "${raw}"`);
        return NaN;
      }
      return raw;
    }
    const text = MenuWorkbook.asText(value);
    if (text.length === 0) return defaultValue;
    const parsed = MenuWorkbook.parseStrictInt(text);
    if (parsed === null) {
      issues.push(`${ctx}: ${field} must be an integer, got "${text}"`);
      return NaN;
    }
    return parsed;
  }

  private static parseBoolean(
    value: CellValue,
    defaultValue: boolean,
    field: string,
    ctx: string,
    issues: string[]
  ): boolean {
    const raw = MenuWorkbook.unwrapCell(value);
    if (raw === null || raw === undefined) return defaultValue;
    if (typeof raw === "boolean") return raw;
    if (typeof raw === "number") {
      if (raw === 1) return true;
      if (raw === 0) return false;
      issues.push(`${ctx}: invalid boolean for ${field} "${raw}"`);
      return defaultValue;
    }
    const text = String(raw).trim().toLowerCase();
    if (text.length === 0) return defaultValue;
    if (text === "true" || text === "yes" || text === "1") return true;
    if (text === "false" || text === "no" || text === "0") return false;
    issues.push(`${ctx}: invalid boolean for ${field} "${text}"`);
    return defaultValue;
  }

  private static columnLetter(colIndex: number): string {
    let n = colIndex;
    let out = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }
}
