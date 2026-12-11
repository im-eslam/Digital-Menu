import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import sharp from "sharp";
import {
  currencySchema,
  MAX_IMAGE_UPLOAD_BYTES,
} from "../../features/menu/dtos/menu-write-dto.ts";
import { AVAILABILITY, BADGES, MENU_LIMITS } from "../../schema/_index.ts";
import type {
  Availability,
  Badge,
} from "../../features/menu/dtos/menu-read-dto.ts";
import { ScriptError } from "./error-shape.ts";

const POPUP_IMAGE_MAX_DIMENSION = 1200;
const PRODUCT_IMAGE_MAX_DIMENSION = 800;
const WEBP_QUALITY = 80;
const PG_INT_MAX = 2_147_483_647;
const TEMPLATE_FORMULA_ROWS = 150;

export const SHEET_NAMES = {
  instructions: "Instructions",
  config: "Config",
  categories: "Categories",
  products: "Products",
  prices: "Prices",
  addons: "Addons",
  productAddons: "Product_Addons",
  relatedProducts: "Related_Products",
  signatures: "Signatures",
  pairings: "Pairings",
  pairingItems: "Pairing_Items",
} as const;

export type ImageSource =
  | { readonly kind: "none" }
  | { readonly kind: "url"; readonly url: string }
  | { readonly kind: "local"; readonly webpBuffer: Buffer };

export interface ParsedMenuConfig {
  readonly currency: string;
  readonly popupEnabled: boolean;
  readonly popupImage: ImageSource;
  readonly popupDelaySeconds: number;
}

export interface ParsedCategory {
  readonly key: string;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly sortOrder: number;
}

export interface ParsedProduct {
  readonly key: string;
  readonly categoryKey: string;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly descriptionEn: string;
  readonly descriptionAr: string;
  readonly availability: Availability;
  readonly badge: Badge | null;
  readonly isSinglePrice: boolean;
  readonly image: ImageSource;
  readonly sortOrder: number;
}

export interface ParsedPriceOption {
  readonly productKey: string;
  readonly nameEn: string | null;
  readonly nameAr: string | null;
  readonly price: number;
  readonly discount: number;
  readonly sortOrder: number;
}

export interface ParsedAddon {
  readonly key: string;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly price: number;
}

export interface ParsedProductAddon {
  readonly productKey: string;
  readonly addonKey: string;
  readonly isBaristaWay: boolean;
  readonly sortOrder: number;
}

export interface ParsedRelatedProduct {
  readonly productKey: string;
  readonly relatedProductKey: string;
  readonly sortOrder: number;
}

export interface ParsedSignature {
  readonly productKey: string;
  readonly sortOrder: number;
}

export interface ParsedPairing {
  readonly codeKey: string;
  readonly price: number;
  readonly discount: number;
  readonly itemProductKeys: readonly string[];
  readonly sortOrder: number;
}

export interface ParsedMenuWorkbook {
  readonly config: ParsedMenuConfig;
  readonly categories: readonly ParsedCategory[];
  readonly products: readonly ParsedProduct[];
  readonly priceOptions: readonly ParsedPriceOption[];
  readonly addons: readonly ParsedAddon[];
  readonly productAddons: readonly ParsedProductAddon[];
  readonly relatedProducts: readonly ParsedRelatedProduct[];
  readonly signatures: readonly ParsedSignature[];
  readonly pairings: readonly ParsedPairing[];
}

interface ColumnDef {
  readonly header: string;
  readonly width: number;
  readonly isAuto?: boolean;
  readonly isRtl?: boolean;
}

const INPUT_HEADER_FILL: ExcelJS.FillPattern = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF1E293B" },
};

const AUTO_HEADER_FILL: ExcelJS.FillPattern = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF475569" },
};

const AUTO_CELL_FILL: ExcelJS.FillPattern = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFF8FAFC" },
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFE2E8F0" } },
  left: { style: "thin", color: { argb: "FFE2E8F0" } },
  bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
  right: { style: "thin", color: { argb: "FFE2E8F0" } },
};

function setupDataSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  tabColorArgb: string,
  columns: readonly ColumnDef[]
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name, {
    properties: { tabColor: { argb: tabColorArgb }, defaultRowHeight: 22 },
    views: [{ state: "frozen", ySplit: 1 }],
  });

  sheet.columns = columns.map((col) => ({
    header: col.header,
    width: col.width,
  }));

  const headerRow = sheet.getRow(1);
  headerRow.height = 28;
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.fill = col.isAuto ? AUTO_HEADER_FILL : INPUT_HEADER_FILL;
    cell.font = {
      name: "Segoe UI",
      size: 10,
      bold: true,
      color: { argb: "FFFFFFFF" },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: col.isRtl ? "right" : "left",
      wrapText: true,
    };
  });

  const lastColLetter = columnLetter(columns.length);
  sheet.autoFilter = `A1:${lastColLetter}1`;

  return sheet;
}

function columnLetter(colNumber: number): string {
  let n = colNumber;
  let result = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function applyListValidation(
  sheet: ExcelJS.Worksheet,
  colLetter: string,
  startRow: number,
  endRow: number,
  formula: string,
  allowBlank = true
): void {
  for (let r = startRow; r <= endRow; r++) {
    sheet.getCell(`${colLetter}${r}`).dataValidation = {
      type: "list",
      allowBlank,
      showErrorMessage: true,
      errorStyle: "error",
      errorTitle: "Invalid Selection",
      error: "Please select a valid value from the dropdown list.",
      formulae: [formula],
    };
  }
}

function styleAutoCell(cell: ExcelJS.Cell, isRtl = false): void {
  cell.fill = AUTO_CELL_FILL;
  cell.font = {
    name: "Segoe UI",
    size: 10,
    color: { argb: "FF334155" },
  };
  cell.border = THIN_BORDER;
  cell.alignment = {
    vertical: "middle",
    horizontal: isRtl ? "right" : "left",
  };
}

function addStatusConditionalFormatting(
  sheet: ExcelJS.Worksheet,
  refRange: string
): void {
  sheet.addConditionalFormatting({
    ref: refRange,
    rules: [
      {
        type: "containsText",
        operator: "containsText",
        text: "⚠",
        priority: 1,
        style: {
          fill: {
            type: "pattern",
            pattern: "solid",
            bgColor: { argb: "FFFEE2E2" },
          },
          font: { color: { argb: "FF991B1B" }, bold: true },
        },
      },
      {
        type: "containsText",
        operator: "containsText",
        text: "✓",
        priority: 2,
        style: {
          fill: {
            type: "pattern",
            pattern: "solid",
            bgColor: { argb: "FFDCFCE7" },
          },
          font: { color: { argb: "FF166534" }, bold: true },
        },
      },
    ],
  });
}

function buildInstructionsSheet(workbook: ExcelJS.Workbook): void {
  const sheet = workbook.addWorksheet(SHEET_NAMES.instructions, {
    properties: { tabColor: { argb: "FF0F172A" }, defaultRowHeight: 22 },
    views: [{ showGridLines: false }],
  });

  sheet.columns = [{ width: 26 }, { width: 88 }];

  const rows: readonly (readonly [string, string])[] = [
    ["Digital Menu — Initial Data Entry Template", ""],
    ["", ""],
    [
      "1. Recommended Entry Order",
      "Fill tabs left-to-right: Config → Categories → Products → Prices → Addons → Product_Addons → Related_Products → Signatures → Pairings → Pairing_Items.",
    ],
    [
      "2. Row Order = Menu Sort Order",
      "The top-to-bottom row order in each sheet becomes the display order in the menu (within each category or product).",
    ],
    [
      "3. Relations & Dropdowns",
      "Products, Prices, Add-ons, Related Products, Signatures, and Pairings link together by English Name. Press Alt + Down Arrow in any dropdown cell to pick from live values.",
    ],
    [
      "4. Auto Preview & Status Columns",
      "Grey '(Auto)' columns calculate Final Price (= Price - Discount), Arabic previews, item counts, and live validation ('✓ OK' or '⚠ ...'). Do not type in '(Auto)' columns — the importer ignores them.",
    ],
    [
      "5. Useful Excel Shortcuts",
      "Alt + ↓ : open dropdown list  |  Ctrl + D : copy cell above (great when entering multiple sizes in Prices)  |  Ctrl + Enter : fill selected cells.",
    ],
    [
      "6. Images (Optional)",
      "In Config (Popup Image) and Products (Image), leave blank, paste an https:// URL, or put a local image path relative to this .xlsx file (e.g. ./images/latte.jpg) to auto-convert to WebP & upload to R2.",
    ],
    [
      "7. Importing via CLI",
      "First run:   npm run menu -- import <clientId> --file backend/templates/menu-template.xlsx",
    ],
    [
      "8. Replacing Existing Menu",
      "Overwrite:   npm run menu -- import <clientId> --file backend/templates/menu-template.xlsx --replace",
    ],
    [
      "9. Regenerating a Blank Sheet",
      "Blank copy:  npm run menu -- template --out backend/templates/blank-menu.xlsx --empty",
    ],
  ];

  rows.forEach(([colA, colB], index) => {
    const row = sheet.getRow(index + 1);
    row.getCell(1).value = colA;
    row.getCell(2).value = colB;

    if (index === 0) {
      row.height = 34;
      sheet.mergeCells("A1:B1");
      const title = row.getCell(1);
      title.fill = INPUT_HEADER_FILL;
      title.font = {
        name: "Segoe UI",
        size: 14,
        bold: true,
        color: { argb: "FFFFFFFF" },
      };
      title.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    } else if (colA) {
      row.height = 28;
      row.getCell(1).font = {
        name: "Segoe UI",
        size: 10,
        bold: true,
        color: { argb: "FF0F172A" },
      };
      row.getCell(2).font = {
        name: "Segoe UI",
        size: 10,
        color: { argb: "FF334155" },
      };
      row.getCell(1).alignment = { vertical: "middle" };
      row.getCell(2).alignment = { vertical: "middle", wrapText: true };
      row.getCell(1).border = THIN_BORDER;
      row.getCell(2).border = THIN_BORDER;
    }
  });
}

export async function writeMenuTemplateWorkbook(
  outputPath: string,
  options: { includeSampleData?: boolean } = {}
): Promise<void> {
  const includeSample = options.includeSampleData ?? true;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Digital Menu CLI";

  buildInstructionsSheet(workbook);

  // 1. Config
  const configSheet = setupDataSheet(workbook, SHEET_NAMES.config, "FF2563EB", [
    { header: "Currency *", width: 16 },
    { header: "Popup Enabled", width: 18 },
    { header: "Popup Image (Path or URL)", width: 38 },
    { header: "Popup Delay (Seconds)", width: 24 },
    { header: "Status (Auto)", width: 42, isAuto: true },
  ]);
  applyListValidation(configSheet, "B", 2, 2, '"TRUE,FALSE"', true);
  if (includeSample) {
    configSheet.getCell("A2").value = "EGP";
    configSheet.getCell("B2").value = false;
    configSheet.getCell("C2").value = "";
    configSheet.getCell("D2").value = 1;
  }
  configSheet.getCell("E2").value = {
    formula:
      'IF(TRIM(A2)="","⚠ Currency required",IF(AND(B2=TRUE,TRIM(C2)=""),"⚠ Popup Image required when Enabled","✓ OK"))',
  };
  styleAutoCell(configSheet.getCell("E2"));
  addStatusConditionalFormatting(configSheet, "E2:E2");

  // 2. Categories
  const categoriesSheet = setupDataSheet(
    workbook,
    SHEET_NAMES.categories,
    "FF0EA5E9",
    [
      { header: "Name (EN) *", width: 28 },
      { header: "Name (AR) *", width: 28, isRtl: true },
      { header: "Products Count (Auto)", width: 22, isAuto: true },
    ]
  );
  if (includeSample) {
    const sampleCategories: readonly (readonly [string, string])[] = [
      ["Espresso Bar", "بار الإسبريسو"],
      ["Iced Coffee", "قهوة مثلجة"],
      ["Bakery & Desserts", "مخبوزات وحلويات"],
    ];
    sampleCategories.forEach(([en, ar], i) => {
      const r = i + 2;
      categoriesSheet.getCell(`A${r}`).value = en;
      categoriesSheet.getCell(`B${r}`).value = ar;
      categoriesSheet.getCell(`B${r}`).alignment = {
        horizontal: "right",
        readingOrder: "rtl",
      };
    });
  }
  for (let r = 2; r <= TEMPLATE_FORMULA_ROWS; r++) {
    const cCell = categoriesSheet.getCell(`C${r}`);
    cCell.value = {
      formula: `IF(TRIM(A${r})="","",COUNTIF(${SHEET_NAMES.products}!$C$2:$C$500,A${r}))`,
    };
    styleAutoCell(cCell);
  }

  // 3. Products
  const productsSheet = setupDataSheet(
    workbook,
    SHEET_NAMES.products,
    "FF10B981",
    [
      { header: "Name (EN) *", width: 28 },
      { header: "Name (AR) *", width: 28, isRtl: true },
      { header: "Category (EN) *", width: 24 },
      { header: "Single Price? *", width: 16 },
      { header: "Availability", width: 16 },
      { header: "Badge", width: 14 },
      { header: "Description (EN)", width: 36 },
      { header: "Description (AR)", width: 36, isRtl: true },
      { header: "Image (Path or URL)", width: 32 },
      { header: "Category AR (Auto)", width: 22, isAuto: true, isRtl: true },
      { header: "Prices Count (Auto)", width: 20, isAuto: true },
      { header: "Status (Auto)", width: 30, isAuto: true },
    ]
  );
  applyListValidation(
    productsSheet,
    "C",
    2,
    TEMPLATE_FORMULA_ROWS,
    `${SHEET_NAMES.categories}!$A$2:$A$200`,
    false
  );
  applyListValidation(
    productsSheet,
    "D",
    2,
    TEMPLATE_FORMULA_ROWS,
    '"TRUE,FALSE"',
    false
  );
  applyListValidation(
    productsSheet,
    "E",
    2,
    TEMPLATE_FORMULA_ROWS,
    `"${AVAILABILITY.join(",")}"`,
    true
  );
  applyListValidation(
    productsSheet,
    "F",
    2,
    TEMPLATE_FORMULA_ROWS,
    `"${BADGES.join(",")}"`,
    true
  );

  if (includeSample) {
    const sampleProducts: readonly (readonly [
      string,
      string,
      string,
      boolean,
      string,
      string,
      string,
      string,
    ])[] = [
      [
        "Double Espresso",
        "دبل إسبريسو",
        "Espresso Bar",
        true,
        "in_stock",
        "top",
        "Rich double shot of specialty house blend.",
        "شوت مزدوج غني من مزيج القهوة المختصة.",
      ],
      [
        "Caffè Latte",
        "كافيه لاتيه",
        "Espresso Bar",
        false,
        "in_stock",
        "",
        "Velvety steamed milk over espresso.",
        "حليب مبخر ناعم مع الإسبريسو.",
      ],
      [
        "Spanish Latte",
        "سبانيش لاتيه",
        "Iced Coffee",
        false,
        "in_stock",
        "new",
        "Chilled espresso with sweetened condensed milk.",
        "إسبريسو بارد مع الحليب المكثف المحلى.",
      ],
      [
        "San Sebastian Cheesecake",
        "تشيز كيك سان سيباستيان",
        "Bakery & Desserts",
        true,
        "in_stock",
        "top",
        "Creamy Basque burnt cheesecake.",
        "تشيز كيك باسك كريمي مخبوز.",
      ],
    ];
    sampleProducts.forEach(
      ([en, ar, cat, single, avail, badge, descEn, descAr], i) => {
        const r = i + 2;
        productsSheet.getCell(`A${r}`).value = en;
        productsSheet.getCell(`B${r}`).value = ar;
        productsSheet.getCell(`B${r}`).alignment = {
          horizontal: "right",
          readingOrder: "rtl",
        };
        productsSheet.getCell(`C${r}`).value = cat;
        productsSheet.getCell(`D${r}`).value = single;
        productsSheet.getCell(`E${r}`).value = avail;
        productsSheet.getCell(`F${r}`).value = badge;
        productsSheet.getCell(`G${r}`).value = descEn;
        productsSheet.getCell(`H${r}`).value = descAr;
        productsSheet.getCell(`H${r}`).alignment = {
          horizontal: "right",
          readingOrder: "rtl",
        };
      }
    );
  }
  for (let r = 2; r <= TEMPLATE_FORMULA_ROWS; r++) {
    const catArCell = productsSheet.getCell(`J${r}`);
    catArCell.value = {
      formula: `IF(TRIM(C${r})="","",IFERROR(VLOOKUP(C${r},${SHEET_NAMES.categories}!$A$2:$B$200,2,FALSE),"⚠ Unknown Category"))`,
    };
    styleAutoCell(catArCell, true);

    const countCell = productsSheet.getCell(`K${r}`);
    countCell.value = {
      formula: `IF(TRIM(A${r})="","",COUNTIF(${SHEET_NAMES.prices}!$A$2:$A$1000,A${r}))`,
    };
    styleAutoCell(countCell);

    const statusCell = productsSheet.getCell(`L${r}`);
    statusCell.value = {
      formula: `IF(TRIM(A${r})="","",IF(ISERROR(MATCH(C${r},${SHEET_NAMES.categories}!$A$2:$A$200,0)),"⚠ Unknown Category",IF(COUNTIF(${SHEET_NAMES.prices}!$A$2:$A$1000,A${r})=0,"⚠ Add price in Prices tab","✓ OK")))`,
    };
    styleAutoCell(statusCell);
  }
  addStatusConditionalFormatting(productsSheet, `J2:L${TEMPLATE_FORMULA_ROWS}`);

  // 4. Prices
  const pricesSheet = setupDataSheet(workbook, SHEET_NAMES.prices, "FF14B8A6", [
    { header: "Product (EN) *", width: 28 },
    { header: "Option Name (EN)", width: 20 },
    { header: "Option Name (AR)", width: 20, isRtl: true },
    { header: "Price *", width: 14 },
    { header: "Discount", width: 14 },
    { header: "Final Price (Auto)", width: 18, isAuto: true },
    { header: "Status (Auto)", width: 28, isAuto: true },
  ]);
  applyListValidation(
    pricesSheet,
    "A",
    2,
    TEMPLATE_FORMULA_ROWS * 2,
    `${SHEET_NAMES.products}!$A$2:$A$500`,
    false
  );
  if (includeSample) {
    const samplePrices: readonly (readonly [
      string,
      string,
      string,
      number,
      number,
    ])[] = [
      ["Double Espresso", "", "", 65, 0],
      ["Caffè Latte", "Regular", "عادي", 85, 0],
      ["Caffè Latte", "Large", "كبير", 100, 10],
      ["Spanish Latte", "Regular", "عادي", 95, 0],
      ["Spanish Latte", "Large", "كبير", 115, 0],
      ["San Sebastian Cheesecake", "", "", 140, 15],
    ];
    samplePrices.forEach(([prod, optEn, optAr, price, disc], i) => {
      const r = i + 2;
      pricesSheet.getCell(`A${r}`).value = prod;
      pricesSheet.getCell(`B${r}`).value = optEn;
      pricesSheet.getCell(`C${r}`).value = optAr;
      pricesSheet.getCell(`C${r}`).alignment = {
        horizontal: "right",
        readingOrder: "rtl",
      };
      pricesSheet.getCell(`D${r}`).value = price;
      pricesSheet.getCell(`E${r}`).value = disc;
    });
  }
  for (let r = 2; r <= TEMPLATE_FORMULA_ROWS * 2; r++) {
    const finalCell = pricesSheet.getCell(`F${r}`);
    finalCell.value = {
      formula: `IF(D${r}="","",D${r}-IF(E${r}="",0,E${r}))`,
    };
    styleAutoCell(finalCell);

    const statusCell = pricesSheet.getCell(`G${r}`);
    statusCell.value = {
      formula: `IF(TRIM(A${r})="","",IF(ISERROR(MATCH(A${r},${SHEET_NAMES.products}!$A$2:$A$500,0)),"⚠ Unknown Product",IF(IF(E${r}="",0,E${r})>D${r},"⚠ Discount > Price","✓ OK")))`,
    };
    styleAutoCell(statusCell);
  }
  addStatusConditionalFormatting(
    pricesSheet,
    `G2:G${TEMPLATE_FORMULA_ROWS * 2}`
  );

  // 5. Addons
  const addonsSheet = setupDataSheet(workbook, SHEET_NAMES.addons, "FF8B5CF6", [
    { header: "Name (EN) *", width: 28 },
    { header: "Name (AR) *", width: 28, isRtl: true },
    { header: "Price *", width: 14 },
    { header: "Linked Products (Auto)", width: 24, isAuto: true },
  ]);
  if (includeSample) {
    const sampleAddons: readonly (readonly [string, string, number])[] = [
      ["Extra Espresso Shot", "شوت إسبريسو إضافي", 25],
      ["Oat Milk", "حليب شوفان", 30],
    ];
    sampleAddons.forEach(([en, ar, price], i) => {
      const r = i + 2;
      addonsSheet.getCell(`A${r}`).value = en;
      addonsSheet.getCell(`B${r}`).value = ar;
      addonsSheet.getCell(`B${r}`).alignment = {
        horizontal: "right",
        readingOrder: "rtl",
      };
      addonsSheet.getCell(`C${r}`).value = price;
    });
  }
  for (let r = 2; r <= TEMPLATE_FORMULA_ROWS; r++) {
    const countCell = addonsSheet.getCell(`D${r}`);
    countCell.value = {
      formula: `IF(TRIM(A${r})="","",COUNTIF(${SHEET_NAMES.productAddons}!$B$2:$B$1000,A${r}))`,
    };
    styleAutoCell(countCell);
  }

  // 6. Product_Addons
  const productAddonsSheet = setupDataSheet(
    workbook,
    SHEET_NAMES.productAddons,
    "FFA855F7",
    [
      { header: "Product (EN) *", width: 28 },
      { header: "Addon (EN) *", width: 28 },
      { header: "Barista's Way?", width: 18 },
      { header: "Addon Price (Auto)", width: 20, isAuto: true },
      { header: "Status (Auto)", width: 28, isAuto: true },
    ]
  );
  applyListValidation(
    productAddonsSheet,
    "A",
    2,
    TEMPLATE_FORMULA_ROWS,
    `${SHEET_NAMES.products}!$A$2:$A$500`,
    false
  );
  applyListValidation(
    productAddonsSheet,
    "B",
    2,
    TEMPLATE_FORMULA_ROWS,
    `${SHEET_NAMES.addons}!$A$2:$A$200`,
    false
  );
  applyListValidation(
    productAddonsSheet,
    "C",
    2,
    TEMPLATE_FORMULA_ROWS,
    '"TRUE,FALSE"',
    true
  );
  if (includeSample) {
    const sampleLinks: readonly (readonly [string, string, boolean])[] = [
      ["Caffè Latte", "Oat Milk", true],
      ["Caffè Latte", "Extra Espresso Shot", false],
      ["Spanish Latte", "Extra Espresso Shot", true],
    ];
    sampleLinks.forEach(([prod, addon, barista], i) => {
      const r = i + 2;
      productAddonsSheet.getCell(`A${r}`).value = prod;
      productAddonsSheet.getCell(`B${r}`).value = addon;
      productAddonsSheet.getCell(`C${r}`).value = barista;
    });
  }
  for (let r = 2; r <= TEMPLATE_FORMULA_ROWS; r++) {
    const priceCell = productAddonsSheet.getCell(`D${r}`);
    priceCell.value = {
      formula: `IF(TRIM(B${r})="","",IFERROR(VLOOKUP(B${r},${SHEET_NAMES.addons}!$A$2:$C$200,3,FALSE),"⚠ Unknown Addon"))`,
    };
    styleAutoCell(priceCell);

    const statusCell = productAddonsSheet.getCell(`E${r}`);
    statusCell.value = {
      formula: `IF(TRIM(A${r})="","",IF(ISERROR(MATCH(A${r},${SHEET_NAMES.products}!$A$2:$A$500,0)),"⚠ Unknown Product",IF(ISERROR(MATCH(B${r},${SHEET_NAMES.addons}!$A$2:$A$200,0)),"⚠ Unknown Addon","✓ OK")))`,
    };
    styleAutoCell(statusCell);
  }
  addStatusConditionalFormatting(
    productAddonsSheet,
    `D2:E${TEMPLATE_FORMULA_ROWS}`
  );

  // 7. Related_Products
  const relatedSheet = setupDataSheet(
    workbook,
    SHEET_NAMES.relatedProducts,
    "FFF59E0B",
    [
      { header: "Product (EN) *", width: 28 },
      { header: "Related Product (EN) *", width: 28 },
      { header: "Status (Auto)", width: 30, isAuto: true },
    ]
  );
  applyListValidation(
    relatedSheet,
    "A",
    2,
    TEMPLATE_FORMULA_ROWS,
    `${SHEET_NAMES.products}!$A$2:$A$500`,
    false
  );
  applyListValidation(
    relatedSheet,
    "B",
    2,
    TEMPLATE_FORMULA_ROWS,
    `${SHEET_NAMES.products}!$A$2:$A$500`,
    false
  );
  if (includeSample) {
    relatedSheet.getCell("A2").value = "Caffè Latte";
    relatedSheet.getCell("B2").value = "San Sebastian Cheesecake";
  }
  for (let r = 2; r <= TEMPLATE_FORMULA_ROWS; r++) {
    const statusCell = relatedSheet.getCell(`C${r}`);
    statusCell.value = {
      formula: `IF(TRIM(A${r})="","",IF(A${r}=B${r},"⚠ Cannot relate to self",IF(OR(ISERROR(MATCH(A${r},${SHEET_NAMES.products}!$A$2:$A$500,0)),ISERROR(MATCH(B${r},${SHEET_NAMES.products}!$A$2:$A$500,0))),"⚠ Unknown Product","✓ OK")))`,
    };
    styleAutoCell(statusCell);
  }
  addStatusConditionalFormatting(relatedSheet, `C2:C${TEMPLATE_FORMULA_ROWS}`);

  // 8. Signatures
  const signaturesSheet = setupDataSheet(
    workbook,
    SHEET_NAMES.signatures,
    "FFEC4899",
    [
      { header: "Product (EN) *", width: 28 },
      { header: "Product AR (Auto)", width: 28, isAuto: true, isRtl: true },
      { header: "Status (Auto)", width: 26, isAuto: true },
    ]
  );
  applyListValidation(
    signaturesSheet,
    "A",
    2,
    TEMPLATE_FORMULA_ROWS,
    `${SHEET_NAMES.products}!$A$2:$A$500`,
    false
  );
  if (includeSample) {
    signaturesSheet.getCell("A2").value = "Spanish Latte";
    signaturesSheet.getCell("A3").value = "San Sebastian Cheesecake";
  }
  for (let r = 2; r <= TEMPLATE_FORMULA_ROWS; r++) {
    const arCell = signaturesSheet.getCell(`B${r}`);
    arCell.value = {
      formula: `IF(TRIM(A${r})="","",IFERROR(VLOOKUP(A${r},${SHEET_NAMES.products}!$A$2:$B$500,2,FALSE),"⚠ Unknown Product"))`,
    };
    styleAutoCell(arCell, true);

    const statusCell = signaturesSheet.getCell(`C${r}`);
    statusCell.value = {
      formula: `IF(TRIM(A${r})="","",IF(ISERROR(MATCH(A${r},${SHEET_NAMES.products}!$A$2:$A$500,0)),"⚠ Unknown Product","✓ OK"))`,
    };
    styleAutoCell(statusCell);
  }
  addStatusConditionalFormatting(
    signaturesSheet,
    `B2:C${TEMPLATE_FORMULA_ROWS}`
  );

  // 9. Pairings
  const pairingsSheet = setupDataSheet(
    workbook,
    SHEET_NAMES.pairings,
    "FFF97316",
    [
      { header: "Pairing Code *", width: 22 },
      { header: "Price *", width: 14 },
      { header: "Discount", width: 14 },
      { header: "Final Price (Auto)", width: 18, isAuto: true },
      { header: "Items Count (Auto)", width: 18, isAuto: true },
      { header: "Status (Auto)", width: 34, isAuto: true },
    ]
  );
  if (includeSample) {
    pairingsSheet.getCell("A2").value = "coffee-and-cake";
    pairingsSheet.getCell("B2").value = 225;
    pairingsSheet.getCell("C2").value = 30;
  }
  for (let r = 2; r <= TEMPLATE_FORMULA_ROWS; r++) {
    const finalCell = pairingsSheet.getCell(`D${r}`);
    finalCell.value = {
      formula: `IF(B${r}="","",B${r}-IF(C${r}="",0,C${r}))`,
    };
    styleAutoCell(finalCell);

    const countCell = pairingsSheet.getCell(`E${r}`);
    countCell.value = {
      formula: `IF(TRIM(A${r})="","",COUNTIF(${SHEET_NAMES.pairingItems}!$A$2:$A$500,A${r}))`,
    };
    styleAutoCell(countCell);

    const statusCell = pairingsSheet.getCell(`F${r}`);
    statusCell.value = {
      formula: `IF(TRIM(A${r})="","",IF(IF(C${r}="",0,C${r})>B${r},"⚠ Discount > Price",IF(COUNTIF(${SHEET_NAMES.pairingItems}!$A$2:$A$500,A${r})<2,"⚠ Needs >= 2 items in Pairing_Items","✓ OK")))`,
    };
    styleAutoCell(statusCell);
  }
  addStatusConditionalFormatting(pairingsSheet, `F2:F${TEMPLATE_FORMULA_ROWS}`);

  // 10. Pairing_Items
  const pairingItemsSheet = setupDataSheet(
    workbook,
    SHEET_NAMES.pairingItems,
    "FFEA580C",
    [
      { header: "Pairing Code *", width: 22 },
      { header: "Product (EN) *", width: 28 },
      { header: "Product AR (Auto)", width: 28, isAuto: true, isRtl: true },
      { header: "Status (Auto)", width: 28, isAuto: true },
    ]
  );
  applyListValidation(
    pairingItemsSheet,
    "A",
    2,
    TEMPLATE_FORMULA_ROWS,
    `${SHEET_NAMES.pairings}!$A$2:$A$200`,
    false
  );
  applyListValidation(
    pairingItemsSheet,
    "B",
    2,
    TEMPLATE_FORMULA_ROWS,
    `${SHEET_NAMES.products}!$A$2:$A$500`,
    false
  );
  if (includeSample) {
    pairingItemsSheet.getCell("A2").value = "coffee-and-cake";
    pairingItemsSheet.getCell("B2").value = "Caffè Latte";
    pairingItemsSheet.getCell("A3").value = "coffee-and-cake";
    pairingItemsSheet.getCell("B3").value = "San Sebastian Cheesecake";
  }
  for (let r = 2; r <= TEMPLATE_FORMULA_ROWS; r++) {
    const arCell = pairingItemsSheet.getCell(`C${r}`);
    arCell.value = {
      formula: `IF(TRIM(B${r})="","",IFERROR(VLOOKUP(B${r},${SHEET_NAMES.products}!$A$2:$B$500,2,FALSE),"⚠ Unknown Product"))`,
    };
    styleAutoCell(arCell, true);

    const statusCell = pairingItemsSheet.getCell(`D${r}`);
    statusCell.value = {
      formula: `IF(TRIM(A${r})="","",IF(ISERROR(MATCH(A${r},${SHEET_NAMES.pairings}!$A$2:$A$200,0)),"⚠ Unknown Pairing Code",IF(ISERROR(MATCH(B${r},${SHEET_NAMES.products}!$A$2:$A$500,0)),"⚠ Unknown Product","✓ OK")))`,
    };
    styleAutoCell(statusCell);
  }
  addStatusConditionalFormatting(
    pairingItemsSheet,
    `C2:D${TEMPLATE_FORMULA_ROWS}`
  );

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await workbook.xlsx.writeFile(outputPath);
}

// ---------------------------------------------------------------------------
// Workbook Parser & Validator
// ---------------------------------------------------------------------------

function normalizeKey(raw: string): string {
  return raw.trim().toLowerCase();
}

function unwrapCellValue(
  cell: ExcelJS.Cell,
  location: string,
  errors: string[]
): unknown {
  const val = cell.value;
  if (val === null || val === undefined) return "";
  if (
    typeof val === "string" ||
    typeof val === "number" ||
    typeof val === "boolean"
  ) {
    return val;
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === "object") {
    if ("error" in val) {
      errors.push(`${location}: cell contains Excel error (${val.error})`);
      return "";
    }
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((part) => part.text).join("");
    }
    if ("text" in val && typeof val.text === "string") {
      return val.text;
    }
    if ("result" in val) {
      const res = val.result;
      if (res && typeof res === "object" && "error" in res) {
        errors.push(
          `${location}: formula evaluated to error (${String(res.error)})`
        );
        return "";
      }
      return res ?? "";
    }
  }
  return String(val);
}

function cellText(
  row: ExcelJS.Row,
  col: number,
  sheetName: string,
  errors: string[]
): string {
  const raw = unwrapCellValue(
    row.getCell(col),
    `[${sheetName} R${row.number}C${col}]`,
    errors
  );
  return String(raw ?? "").trim();
}

function isRowBlank(
  row: ExcelJS.Row,
  inputCols: number,
  sheetName: string,
  errors: string[]
): boolean {
  for (let c = 1; c <= inputCols; c++) {
    if (cellText(row, c, sheetName, errors) !== "") {
      return false;
    }
  }
  return true;
}

function parseBooleanCell(
  row: ExcelJS.Row,
  col: number,
  sheetName: string,
  fieldLabel: string,
  defaultValue: boolean | null,
  errors: string[]
): boolean {
  const raw = unwrapCellValue(
    row.getCell(col),
    `[${sheetName} row ${row.number} "${fieldLabel}"]`,
    errors
  );
  if (typeof raw === "boolean") return raw;
  const str = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (str === "") {
    if (defaultValue !== null) return defaultValue;
    errors.push(
      `[${sheetName} row ${row.number}] "${fieldLabel}" is required (TRUE or FALSE)`
    );
    return false;
  }
  if (str === "true" || str === "yes" || str === "1") return true;
  if (str === "false" || str === "no" || str === "0") return false;
  errors.push(
    `[${sheetName} row ${row.number}] "${fieldLabel}" must be TRUE or FALSE (got "${str}")`
  );
  return false;
}

function parseNonNegativeIntCell(
  row: ExcelJS.Row,
  col: number,
  sheetName: string,
  fieldLabel: string,
  defaultValue: number | null,
  errors: string[]
): number {
  const raw = unwrapCellValue(
    row.getCell(col),
    `[${sheetName} row ${row.number} "${fieldLabel}"]`,
    errors
  );
  if (raw === "" || raw === null || raw === undefined) {
    if (defaultValue !== null) return defaultValue;
    errors.push(`[${sheetName} row ${row.number}] "${fieldLabel}" is required`);
    return 0;
  }
  const num = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (
    !Number.isFinite(num) ||
    !Number.isInteger(num) ||
    num < 0 ||
    num > PG_INT_MAX
  ) {
    errors.push(
      `[${sheetName} row ${row.number}] "${fieldLabel}" must be a whole number >= 0 (got "${String(raw)}")`
    );
    return 0;
  }
  return num;
}

function parseRequiredString(
  row: ExcelJS.Row,
  col: number,
  sheetName: string,
  fieldLabel: string,
  maxLength: number,
  errors: string[]
): string {
  const val = cellText(row, col, sheetName, errors);
  if (val === "") {
    errors.push(`[${sheetName} row ${row.number}] "${fieldLabel}" is required`);
    return "";
  }
  if (val.includes("\0")) {
    errors.push(
      `[${sheetName} row ${row.number}] "${fieldLabel}" contains invalid null byte`
    );
  }
  if (val.length > maxLength) {
    errors.push(
      `[${sheetName} row ${row.number}] "${fieldLabel}" exceeds ${maxLength} characters (${val.length})`
    );
  }
  return val;
}

function parseOptionalString(
  row: ExcelJS.Row,
  col: number,
  sheetName: string,
  fieldLabel: string,
  maxLength: number,
  errors: string[]
): string {
  const val = cellText(row, col, sheetName, errors);
  if (val.includes("\0")) {
    errors.push(
      `[${sheetName} row ${row.number}] "${fieldLabel}" contains invalid null byte`
    );
  }
  if (val.length > maxLength) {
    errors.push(
      `[${sheetName} row ${row.number}] "${fieldLabel}" exceeds ${maxLength} characters (${val.length})`
    );
  }
  return val;
}

async function resolveImageCell(
  rawValue: string,
  baseDir: string,
  maxDimension: number,
  location: string,
  errors: string[]
): Promise<ImageSource> {
  if (rawValue === "") {
    return { kind: "none" };
  }

  if (/^https?:\/\//i.test(rawValue)) {
    if (rawValue.length > MENU_LIMITS.image.max || rawValue.includes("\0")) {
      errors.push(
        `${location}: image URL must be at most ${MENU_LIMITS.image.max} characters`
      );
    }
    return { kind: "url", url: rawValue };
  }

  const resolvedPath = path.resolve(baseDir, rawValue);
  let stat;
  try {
    stat = await fs.stat(resolvedPath);
  } catch {
    errors.push(`${location}: local image file not found at "${resolvedPath}"`);
    return { kind: "none" };
  }

  if (!stat.isFile()) {
    errors.push(`${location}: "${resolvedPath}" is not a file`);
    return { kind: "none" };
  }
  if (stat.size === 0 || stat.size > MAX_IMAGE_UPLOAD_BYTES) {
    errors.push(
      `${location}: image file "${resolvedPath}" must be between 1 byte and 5 MiB`
    );
    return { kind: "none" };
  }

  try {
    const fileBuffer = await fs.readFile(resolvedPath);
    const webpBuffer = await sharp(fileBuffer)
      .rotate()
      .resize({
        width: maxDimension,
        height: maxDimension,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();
    return { kind: "local", webpBuffer };
  } catch {
    errors.push(
      `${location}: failed to decode "${resolvedPath}" as a valid image`
    );
    return { kind: "none" };
  }
}

export async function parseMenuWorkbook(
  filePath: string,
  exitCodes: { invalidFile: number; invalidWorkbook: number }
): Promise<ParsedMenuWorkbook> {
  const resolvedFile = path.resolve(filePath);
  try {
    const stat = await fs.stat(resolvedFile);
    if (!stat.isFile()) {
      throw new ScriptError(
        `File "${filePath}" is not a regular file.`,
        exitCodes.invalidFile
      );
    }
  } catch (err) {
    if (err instanceof ScriptError) throw err;
    throw new ScriptError(
      `Cannot read Excel file "${filePath}".`,
      exitCodes.invalidFile,
      err
    );
  }

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.readFile(resolvedFile);
  } catch (err) {
    throw new ScriptError(
      `Invalid .xlsx workbook "${filePath}": ${err instanceof Error ? err.message : String(err)}`,
      exitCodes.invalidWorkbook,
      err
    );
  }

  const baseDir = path.dirname(resolvedFile);
  const errors: string[] = [];

  const requiredSheets = [
    SHEET_NAMES.config,
    SHEET_NAMES.categories,
    SHEET_NAMES.products,
    SHEET_NAMES.prices,
  ];
  for (const name of requiredSheets) {
    if (!workbook.getWorksheet(name)) {
      errors.push(`Missing required worksheet "${name}"`);
    }
  }
  if (errors.length > 0) {
    throw new ScriptError(
      `Workbook validation failed:\n  - ${errors.join("\n  - ")}`,
      exitCodes.invalidWorkbook
    );
  }

  // 1. Parse Config (row 2)
  const configSheet = workbook.getWorksheet(SHEET_NAMES.config)!;
  const configRow = configSheet.getRow(2);
  const rawCurrency = cellText(configRow, 1, SHEET_NAMES.config, errors);
  const parsedCurrency = currencySchema.safeParse(rawCurrency);
  if (!parsedCurrency.success) {
    errors.push(
      `[${SHEET_NAMES.config} row 2] "Currency" must be 1–${MENU_LIMITS.currency.max} characters (got "${rawCurrency}")`
    );
  }
  const popupEnabled = parseBooleanCell(
    configRow,
    2,
    SHEET_NAMES.config,
    "Popup Enabled",
    false,
    errors
  );
  const rawPopupImage = cellText(configRow, 3, SHEET_NAMES.config, errors);
  const popupImage = await resolveImageCell(
    rawPopupImage,
    baseDir,
    POPUP_IMAGE_MAX_DIMENSION,
    `[${SHEET_NAMES.config} row 2 "Popup Image"]`,
    errors
  );
  const popupDelaySeconds = parseNonNegativeIntCell(
    configRow,
    4,
    SHEET_NAMES.config,
    "Popup Delay (Seconds)",
    1,
    errors
  );
  if (popupEnabled && popupImage.kind === "none") {
    errors.push(
      `[${SHEET_NAMES.config} row 2] Popup cannot be enabled without a Popup Image`
    );
  }

  // 2. Parse Categories
  const categoriesSheet = workbook.getWorksheet(SHEET_NAMES.categories)!;
  const categories: ParsedCategory[] = [];
  const categoryKeySet = new Set<string>();
  for (let r = 2; r <= categoriesSheet.rowCount; r++) {
    const row = categoriesSheet.getRow(r);
    if (isRowBlank(row, 2, SHEET_NAMES.categories, errors)) continue;

    const nameEn = parseRequiredString(
      row,
      1,
      SHEET_NAMES.categories,
      "Name (EN)",
      MENU_LIMITS.name.max,
      errors
    );
    const nameAr = parseRequiredString(
      row,
      2,
      SHEET_NAMES.categories,
      "Name (AR)",
      MENU_LIMITS.name.max,
      errors
    );
    if (!nameEn) continue;

    const key = normalizeKey(nameEn);
    if (categoryKeySet.has(key)) {
      errors.push(
        `[${SHEET_NAMES.categories} row ${r}] Duplicate category Name (EN) "${nameEn}"`
      );
      continue;
    }
    categoryKeySet.add(key);
    categories.push({
      key,
      nameEn,
      nameAr,
      sortOrder: categories.length,
    });
  }

  // 3. Parse Products
  const productsSheet = workbook.getWorksheet(SHEET_NAMES.products)!;
  const products: ParsedProduct[] = [];
  const productKeySet = new Set<string>();
  const productOrderByCategory = new Map<string, number>();

  for (let r = 2; r <= productsSheet.rowCount; r++) {
    const row = productsSheet.getRow(r);
    if (isRowBlank(row, 9, SHEET_NAMES.products, errors)) continue;

    const nameEn = parseRequiredString(
      row,
      1,
      SHEET_NAMES.products,
      "Name (EN)",
      MENU_LIMITS.name.max,
      errors
    );
    const nameAr = parseRequiredString(
      row,
      2,
      SHEET_NAMES.products,
      "Name (AR)",
      MENU_LIMITS.name.max,
      errors
    );
    const categoryName = parseRequiredString(
      row,
      3,
      SHEET_NAMES.products,
      "Category (EN)",
      MENU_LIMITS.name.max,
      errors
    );
    const isSinglePrice = parseBooleanCell(
      row,
      4,
      SHEET_NAMES.products,
      "Single Price?",
      null,
      errors
    );

    const rawAvailability = cellText(row, 5, SHEET_NAMES.products, errors);
    let availability: Availability = AVAILABILITY[0];
    if (rawAvailability !== "") {
      if ((AVAILABILITY as readonly string[]).includes(rawAvailability)) {
        availability = rawAvailability as Availability;
      } else {
        errors.push(
          `[${SHEET_NAMES.products} row ${r}] "Availability" must be one of: ${AVAILABILITY.join(", ")} (got "${rawAvailability}")`
        );
      }
    }

    const rawBadge = cellText(row, 6, SHEET_NAMES.products, errors);
    let badge: Badge | null = null;
    if (rawBadge !== "") {
      if ((BADGES as readonly string[]).includes(rawBadge)) {
        badge = rawBadge as Badge;
      } else {
        errors.push(
          `[${SHEET_NAMES.products} row ${r}] "Badge" must be one of: ${BADGES.join(", ")} or blank (got "${rawBadge}")`
        );
      }
    }

    const descriptionEn = parseOptionalString(
      row,
      7,
      SHEET_NAMES.products,
      "Description (EN)",
      MENU_LIMITS.description.max,
      errors
    );
    const descriptionAr = parseOptionalString(
      row,
      8,
      SHEET_NAMES.products,
      "Description (AR)",
      MENU_LIMITS.description.max,
      errors
    );
    const rawImage = cellText(row, 9, SHEET_NAMES.products, errors);
    const image = await resolveImageCell(
      rawImage,
      baseDir,
      PRODUCT_IMAGE_MAX_DIMENSION,
      `[${SHEET_NAMES.products} row ${r} "Image"]`,
      errors
    );

    if (!nameEn) continue;
    const key = normalizeKey(nameEn);
    if (productKeySet.has(key)) {
      errors.push(
        `[${SHEET_NAMES.products} row ${r}] Duplicate product Name (EN) "${nameEn}"`
      );
      continue;
    }

    const categoryKey = normalizeKey(categoryName);
    if (categoryName && !categoryKeySet.has(categoryKey)) {
      errors.push(
        `[${SHEET_NAMES.products} row ${r}] Unknown category "${categoryName}" (not found in ${SHEET_NAMES.categories} tab)`
      );
    }

    const sortOrder = productOrderByCategory.get(categoryKey) ?? 0;
    productOrderByCategory.set(categoryKey, sortOrder + 1);
    productKeySet.add(key);

    products.push({
      key,
      categoryKey,
      nameEn,
      nameAr,
      descriptionEn,
      descriptionAr,
      availability,
      badge,
      isSinglePrice,
      image,
      sortOrder,
    });
  }

  // 4. Parse Prices
  const pricesSheet = workbook.getWorksheet(SHEET_NAMES.prices)!;
  const priceOptions: ParsedPriceOption[] = [];
  const priceOrderByProduct = new Map<string, number>();

  for (let r = 2; r <= pricesSheet.rowCount; r++) {
    const row = pricesSheet.getRow(r);
    if (isRowBlank(row, 5, SHEET_NAMES.prices, errors)) continue;

    const productName = parseRequiredString(
      row,
      1,
      SHEET_NAMES.prices,
      "Product (EN)",
      MENU_LIMITS.name.max,
      errors
    );
    const optEn = parseOptionalString(
      row,
      2,
      SHEET_NAMES.prices,
      "Option Name (EN)",
      MENU_LIMITS.priceOptionName.max,
      errors
    );
    const optAr = parseOptionalString(
      row,
      3,
      SHEET_NAMES.prices,
      "Option Name (AR)",
      MENU_LIMITS.priceOptionName.max,
      errors
    );
    const price = parseNonNegativeIntCell(
      row,
      4,
      SHEET_NAMES.prices,
      "Price",
      null,
      errors
    );
    const discount = parseNonNegativeIntCell(
      row,
      5,
      SHEET_NAMES.prices,
      "Discount",
      0,
      errors
    );

    if (discount > price) {
      errors.push(
        `[${SHEET_NAMES.prices} row ${r}] Discount (${discount}) cannot exceed Price (${price})`
      );
    }

    const productKey = normalizeKey(productName);
    if (productName && !productKeySet.has(productKey)) {
      errors.push(
        `[${SHEET_NAMES.prices} row ${r}] Unknown product "${productName}" (not found in ${SHEET_NAMES.products} tab)`
      );
    }

    const sortOrder = priceOrderByProduct.get(productKey) ?? 0;
    priceOrderByProduct.set(productKey, sortOrder + 1);

    priceOptions.push({
      productKey,
      nameEn: optEn === "" ? null : optEn,
      nameAr: optAr === "" ? null : optAr,
      price,
      discount,
      sortOrder,
    });
  }

  // 5. Parse Addons (optional sheet)
  const addonsSheet = workbook.getWorksheet(SHEET_NAMES.addons);
  const addons: ParsedAddon[] = [];
  const addonKeySet = new Set<string>();
  if (addonsSheet) {
    for (let r = 2; r <= addonsSheet.rowCount; r++) {
      const row = addonsSheet.getRow(r);
      if (isRowBlank(row, 3, SHEET_NAMES.addons, errors)) continue;

      const nameEn = parseRequiredString(
        row,
        1,
        SHEET_NAMES.addons,
        "Name (EN)",
        MENU_LIMITS.name.max,
        errors
      );
      const nameAr = parseRequiredString(
        row,
        2,
        SHEET_NAMES.addons,
        "Name (AR)",
        MENU_LIMITS.name.max,
        errors
      );
      const price = parseNonNegativeIntCell(
        row,
        3,
        SHEET_NAMES.addons,
        "Price",
        null,
        errors
      );

      if (!nameEn) continue;
      const key = normalizeKey(nameEn);
      if (addonKeySet.has(key)) {
        errors.push(
          `[${SHEET_NAMES.addons} row ${r}] Duplicate addon Name (EN) "${nameEn}"`
        );
        continue;
      }
      addonKeySet.add(key);
      addons.push({ key, nameEn, nameAr, price });
    }
  }

  // 6. Parse Product_Addons (optional sheet)
  const productAddonsSheet = workbook.getWorksheet(SHEET_NAMES.productAddons);
  const productAddons: ParsedProductAddon[] = [];
  const seenProductAddons = new Set<string>();
  const addonOrderByProduct = new Map<string, number>();
  if (productAddonsSheet) {
    for (let r = 2; r <= productAddonsSheet.rowCount; r++) {
      const row = productAddonsSheet.getRow(r);
      if (isRowBlank(row, 3, SHEET_NAMES.productAddons, errors)) continue;

      const productName = parseRequiredString(
        row,
        1,
        SHEET_NAMES.productAddons,
        "Product (EN)",
        MENU_LIMITS.name.max,
        errors
      );
      const addonName = parseRequiredString(
        row,
        2,
        SHEET_NAMES.productAddons,
        "Addon (EN)",
        MENU_LIMITS.name.max,
        errors
      );
      const isBaristaWay = parseBooleanCell(
        row,
        3,
        SHEET_NAMES.productAddons,
        "Barista's Way?",
        false,
        errors
      );

      const productKey = normalizeKey(productName);
      const addonKey = normalizeKey(addonName);
      if (productName && !productKeySet.has(productKey)) {
        errors.push(
          `[${SHEET_NAMES.productAddons} row ${r}] Unknown product "${productName}"`
        );
      }
      if (addonName && !addonKeySet.has(addonKey)) {
        errors.push(
          `[${SHEET_NAMES.productAddons} row ${r}] Unknown addon "${addonName}"`
        );
      }

      const pairKey = `${productKey}::${addonKey}`;
      if (seenProductAddons.has(pairKey)) {
        errors.push(
          `[${SHEET_NAMES.productAddons} row ${r}] Duplicate link between "${productName}" and "${addonName}"`
        );
        continue;
      }
      seenProductAddons.add(pairKey);

      const sortOrder = addonOrderByProduct.get(productKey) ?? 0;
      addonOrderByProduct.set(productKey, sortOrder + 1);
      productAddons.push({ productKey, addonKey, isBaristaWay, sortOrder });
    }
  }

  // 7. Parse Related_Products (optional sheet)
  const relatedSheet = workbook.getWorksheet(SHEET_NAMES.relatedProducts);
  const relatedProducts: ParsedRelatedProduct[] = [];
  const seenRelated = new Set<string>();
  const relatedOrderByProduct = new Map<string, number>();
  if (relatedSheet) {
    for (let r = 2; r <= relatedSheet.rowCount; r++) {
      const row = relatedSheet.getRow(r);
      if (isRowBlank(row, 2, SHEET_NAMES.relatedProducts, errors)) continue;

      const productName = parseRequiredString(
        row,
        1,
        SHEET_NAMES.relatedProducts,
        "Product (EN)",
        MENU_LIMITS.name.max,
        errors
      );
      const relatedName = parseRequiredString(
        row,
        2,
        SHEET_NAMES.relatedProducts,
        "Related Product (EN)",
        MENU_LIMITS.name.max,
        errors
      );

      const productKey = normalizeKey(productName);
      const relatedProductKey = normalizeKey(relatedName);
      if (productName && !productKeySet.has(productKey)) {
        errors.push(
          `[${SHEET_NAMES.relatedProducts} row ${r}] Unknown product "${productName}"`
        );
      }
      if (relatedName && !productKeySet.has(relatedProductKey)) {
        errors.push(
          `[${SHEET_NAMES.relatedProducts} row ${r}] Unknown related product "${relatedName}"`
        );
      }
      if (productKey && productKey === relatedProductKey) {
        errors.push(
          `[${SHEET_NAMES.relatedProducts} row ${r}] Product "${productName}" cannot be related to itself`
        );
        continue;
      }

      const pairKey = `${productKey}::${relatedProductKey}`;
      if (seenRelated.has(pairKey)) {
        errors.push(
          `[${SHEET_NAMES.relatedProducts} row ${r}] Duplicate related link between "${productName}" and "${relatedName}"`
        );
        continue;
      }
      seenRelated.add(pairKey);

      const sortOrder = relatedOrderByProduct.get(productKey) ?? 0;
      relatedOrderByProduct.set(productKey, sortOrder + 1);
      relatedProducts.push({ productKey, relatedProductKey, sortOrder });
    }
  }

  // 8. Parse Signatures (optional sheet)
  const signaturesSheet = workbook.getWorksheet(SHEET_NAMES.signatures);
  const signatures: ParsedSignature[] = [];
  const seenSignatures = new Set<string>();
  if (signaturesSheet) {
    for (let r = 2; r <= signaturesSheet.rowCount; r++) {
      const row = signaturesSheet.getRow(r);
      if (isRowBlank(row, 1, SHEET_NAMES.signatures, errors)) continue;

      const productName = parseRequiredString(
        row,
        1,
        SHEET_NAMES.signatures,
        "Product (EN)",
        MENU_LIMITS.name.max,
        errors
      );
      const productKey = normalizeKey(productName);
      if (productName && !productKeySet.has(productKey)) {
        errors.push(
          `[${SHEET_NAMES.signatures} row ${r}] Unknown product "${productName}"`
        );
      }
      if (seenSignatures.has(productKey)) {
        errors.push(
          `[${SHEET_NAMES.signatures} row ${r}] Duplicate signature product "${productName}"`
        );
        continue;
      }
      seenSignatures.add(productKey);
      signatures.push({ productKey, sortOrder: signatures.length });
    }
  }

  // 9. Parse Pairings + Pairing_Items (optional sheets)
  const pairingsSheet = workbook.getWorksheet(SHEET_NAMES.pairings);
  const pairingItemsSheet = workbook.getWorksheet(SHEET_NAMES.pairingItems);
  const rawPairings: {
    code: string;
    codeKey: string;
    rowNum: number;
    price: number;
    discount: number;
    sortOrder: number;
  }[] = [];
  const pairingKeySet = new Set<string>();

  if (pairingsSheet) {
    for (let r = 2; r <= pairingsSheet.rowCount; r++) {
      const row = pairingsSheet.getRow(r);
      if (isRowBlank(row, 3, SHEET_NAMES.pairings, errors)) continue;

      const code = parseRequiredString(
        row,
        1,
        SHEET_NAMES.pairings,
        "Pairing Code",
        MENU_LIMITS.name.max,
        errors
      );
      const price = parseNonNegativeIntCell(
        row,
        2,
        SHEET_NAMES.pairings,
        "Price",
        null,
        errors
      );
      const discount = parseNonNegativeIntCell(
        row,
        3,
        SHEET_NAMES.pairings,
        "Discount",
        0,
        errors
      );

      if (discount > price) {
        errors.push(
          `[${SHEET_NAMES.pairings} row ${r}] Discount (${discount}) cannot exceed Price (${price})`
        );
      }
      if (!code) continue;

      const codeKey = normalizeKey(code);
      if (pairingKeySet.has(codeKey)) {
        errors.push(
          `[${SHEET_NAMES.pairings} row ${r}] Duplicate Pairing Code "${code}"`
        );
        continue;
      }
      pairingKeySet.add(codeKey);
      rawPairings.push({
        code,
        codeKey,
        rowNum: r,
        price,
        discount,
        sortOrder: rawPairings.length,
      });
    }
  }

  const itemsByPairing = new Map<string, string[]>();
  const seenPairingItems = new Set<string>();
  if (pairingItemsSheet) {
    for (let r = 2; r <= pairingItemsSheet.rowCount; r++) {
      const row = pairingItemsSheet.getRow(r);
      if (isRowBlank(row, 2, SHEET_NAMES.pairingItems, errors)) continue;

      const code = parseRequiredString(
        row,
        1,
        SHEET_NAMES.pairingItems,
        "Pairing Code",
        MENU_LIMITS.name.max,
        errors
      );
      const productName = parseRequiredString(
        row,
        2,
        SHEET_NAMES.pairingItems,
        "Product (EN)",
        MENU_LIMITS.name.max,
        errors
      );

      const codeKey = normalizeKey(code);
      const productKey = normalizeKey(productName);

      if (code && !pairingKeySet.has(codeKey)) {
        errors.push(
          `[${SHEET_NAMES.pairingItems} row ${r}] Unknown Pairing Code "${code}" (not found in ${SHEET_NAMES.pairings} tab)`
        );
      }
      if (productName && !productKeySet.has(productKey)) {
        errors.push(
          `[${SHEET_NAMES.pairingItems} row ${r}] Unknown product "${productName}"`
        );
      }

      const pairKey = `${codeKey}::${productKey}`;
      if (seenPairingItems.has(pairKey)) {
        errors.push(
          `[${SHEET_NAMES.pairingItems} row ${r}] Duplicate product "${productName}" in pairing "${code}"`
        );
        continue;
      }
      seenPairingItems.add(pairKey);

      const list = itemsByPairing.get(codeKey) ?? [];
      list.push(productKey);
      itemsByPairing.set(codeKey, list);
    }
  }

  const pairings: ParsedPairing[] = [];
  for (const p of rawPairings) {
    const itemProductKeys = itemsByPairing.get(p.codeKey) ?? [];
    if (itemProductKeys.length < 2) {
      errors.push(
        `[${SHEET_NAMES.pairings} row ${p.rowNum}] Pairing "${p.code}" must have at least 2 products in ${SHEET_NAMES.pairingItems} (found ${itemProductKeys.length})`
      );
      continue;
    }
    pairings.push({
      codeKey: p.codeKey,
      price: p.price,
      discount: p.discount,
      itemProductKeys,
      sortOrder: p.sortOrder,
    });
  }

  if (errors.length > 0) {
    throw new ScriptError(
      `Workbook validation failed with ${errors.length} error(s):\n  - ${errors.join("\n  - ")}`,
      exitCodes.invalidWorkbook
    );
  }

  return {
    config: {
      currency: parsedCurrency.data!,
      popupEnabled,
      popupImage,
      popupDelaySeconds,
    },
    categories,
    products,
    priceOptions,
    addons,
    productAddons,
    relatedProducts,
    signatures,
    pairings,
  };
}
