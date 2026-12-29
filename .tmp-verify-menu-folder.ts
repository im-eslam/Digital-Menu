import assert from "node:assert/strict";
import { execSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { Workbook } from "@cj-tech-master/excelts";
import pg from "pg";

setDefaultAutoSelectFamilyAttemptTimeout(2_000);

const rawDbUrl = process.env.DATABASE_URL;
assert(rawDbUrl, "DATABASE_URL must be set");

const schemaName = `tmp_menu_mod_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const adminClient = new pg.Client({ connectionString: rawDbUrl });
const workDir = await mkdtemp(path.join(tmpdir(), "menu-mod-test-"));

try {
  await adminClient.connect();
  await adminClient.query(`CREATE SCHEMA "${schemaName}"`);

  const exportedSql = execSync("npx drizzle-kit export", {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const scopedSql = exportedSql.replaceAll('"public".', `"${schemaName}".`);
  await adminClient.query(`SET search_path TO "${schemaName}"`);
  await adminClient.query(scopedSql);

  const scopedUrl = new URL(rawDbUrl);
  scopedUrl.searchParams.set("options", `-csearch_path=${schemaName}`);
  process.env.DATABASE_URL = scopedUrl.toString();

  const [
    { db },
    { r2Client },
    { ClientRepository },
    { MenuConfigRepository },
    { MenuWorkbook, MenuSheetError, SHEET_NAMES },
    { MenuExporter },
    { MenuImporter },
    { MAX_IMAGE_UPLOAD_BYTES },
  ] = await Promise.all([
    import("./backend/lib/db.ts"),
    import("./backend/lib/r2.ts"),
    import("./backend/repositories/clients.ts"),
    import("./backend/repositories/menu-config.ts"),
    import("./backend/scripts/menu/sheet.ts"),
    import("./backend/scripts/menu/export.ts"),
    import("./backend/scripts/menu/import.ts"),
    import("./backend/routes/menu/dtos/write/_lib.ts"),
  ]);

  const r2Store = new Map<string, { contentType?: string; size: number }>();
  const origSend = r2Client.send.bind(r2Client);
  r2Client.send = (async (cmd: unknown) => {
    if (cmd instanceof PutObjectCommand) {
      const { Key, Body, ContentType } = cmd.input;
      r2Store.set(Key!, {
        contentType: ContentType,
        size:
          Body instanceof Buffer || Body instanceof Uint8Array
            ? Body.byteLength
            : 0,
      });
      return { ETag: `"etag-${Key}"` };
    }
    if (cmd instanceof DeleteObjectCommand) {
      r2Store.delete(cmd.input.Key!);
      return {};
    }
    if (cmd instanceof DeleteObjectsCommand) {
      const keys = (cmd.input.Delete?.Objects ?? []).map((o) => o.Key!);
      for (const k of keys) r2Store.delete(k);
      return { Deleted: keys.map((Key) => ({ Key })) };
    }
    throw new Error(`Unexpected R2 command: ${String(cmd)}`);
  }) as typeof r2Client.send;

  try {
    // 1. Verify blank template workbook: 10 tabs, ZERO mock rows, hidden IDs, dropdowns, checkboxes, RTL Arabic!
    const tplPath = path.join(workDir, "blank-template.xlsx");
    await MenuWorkbook.writeTemplate(tplPath);

    // Inspect raw .xlsx metadata directly via Workbook
    const rawWb = new Workbook();
    await rawWb.xlsx.readFile(tplPath);
    assert.equal(rawWb.worksheets.length, 10, "Expected 10 relational tabs");
    assert.equal(rawWb.getWorksheet(SHEET_NAMES.categories)!.getColumn(1).hidden, true);
    assert.equal(rawWb.getWorksheet(SHEET_NAMES.addons)!.getColumn(1).hidden, true);
    assert.equal(rawWb.getWorksheet(SHEET_NAMES.products)!.getColumn(1).hidden, true);
    assert.equal(rawWb.getWorksheet(SHEET_NAMES.pairings)!.getColumn(1).hidden, true);

    const wsProd = rawWb.getWorksheet(SHEET_NAMES.products)!;
    assert.equal(
      wsProd.dataValidations.find("B2")?.formulae?.[0],
      "Categories!$B$2:$B$500"
    );
    assert.equal(wsProd.dataValidations.find("H2")?.formulae?.[0], '"new,top"');
    assert.equal(wsProd.getRow(2).getCell(4).alignment?.readingOrder, "rtl");

    const wsProdAddons = rawWb.getWorksheet(SHEET_NAMES.productAddons)!;
    assert.equal(
      wsProdAddons.dataValidations.find("A2")?.formulae?.[0],
      "Products!$C$2:$C$500"
    );
    assert.equal(
      wsProdAddons.dataValidations.find("B2")?.formulae?.[0],
      "Addons!$B$2:$B$500"
    );

    // Reading blank template must return 0 data rows across all 10 tabs (pre-wired checkboxes ignored!)
    const readBlank = await MenuWorkbook.read(tplPath);
    assert.deepEqual(readBlank, {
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
    });

    // 2. Seed inactive client + import full 10-tab workbook with local images & duplicate product names
    const client = await ClientRepository.insert({
      id: "brew-sheet",
      path: "brew-sheet",
      name: "Brew Sheet",
      isActive: false,
    });
    const config = await MenuConfigRepository.insert({
      clientId: client.id,
      currency: "EGP",
    });

    const imgDir = path.join(workDir, "images");
    await mkdir(imgDir, { recursive: true });
    await writeFile(path.join(imgDir, "mocha.png"), Buffer.from([1, 2, 3, 4]));
    await writeFile(path.join(imgDir, "mocha2.jpg"), Buffer.from([5, 6, 7, 8]));
    await writeFile(path.join(imgDir, "popup.webp"), Buffer.from([9, 10, 11]));

    const freshPath = path.join(workDir, "fresh.xlsx");
    await MenuWorkbook.write(
      {
        categories: [
          { rowNumber: 0, nameEn: "Hot Coffee", nameAr: "قهوة ساخنة" },
          { rowNumber: 0, nameEn: "Iced Coffee", nameAr: "قهوة باردة" },
        ],
        addons: [
          { rowNumber: 0, nameEn: "Oat Milk", nameAr: "حليب شوفان", price: 30, isAvailable: true },
          { rowNumber: 0, nameEn: "Caramel", nameAr: "كراميل", price: 20, isAvailable: false },
        ],
        products: [
          {
            rowNumber: 0,
            category: "Hot Coffee",
            nameEn: "Mocha",
            nameAr: "موكا ساخن",
            descriptionEn: "Rich chocolate espresso",
            descriptionAr: "إسبريسو بالشوكولاتة",
            isAvailable: true,
            badge: "top",
            image: "images/mocha.png",
          },
          {
            rowNumber: 0,
            category: "Iced Coffee",
            nameEn: "Mocha",
            nameAr: "موكا بارد",
            descriptionEn: "Chilled mocha",
            descriptionAr: "موكا مثلج",
            isAvailable: true,
            badge: "new",
            image: "",
          },
          {
            rowNumber: 0,
            category: "",
            nameEn: "Water",
            nameAr: "مياه",
            descriptionEn: "",
            descriptionAr: "",
            isAvailable: true,
            badge: null,
            image: "",
          },
        ],
        productPrices: [
          { rowNumber: 0, product: "Hot Coffee / Mocha", nameEn: null, nameAr: null, price: 85, discount: 10 },
          { rowNumber: 0, product: "Iced Coffee / Mocha", nameEn: "Regular", nameAr: "عادي", price: 90, discount: 0 },
          { rowNumber: 0, product: "Iced Coffee / Mocha", nameEn: "Large", nameAr: "كبير", price: 110, discount: 15 },
          { rowNumber: 0, product: "Water", nameEn: null, nameAr: null, price: 20, discount: 0 },
        ],
        productAddons: [
          { rowNumber: 0, product: "Hot Coffee / Mocha", addon: "Oat Milk", isBaristaWay: true },
          { rowNumber: 0, product: "Hot Coffee / Mocha", addon: "Caramel", isBaristaWay: false },
          { rowNumber: 0, product: "Iced Coffee / Mocha", addon: "Oat Milk", isBaristaWay: false },
        ],
        productRelated: [
          { rowNumber: 0, product: "Hot Coffee / Mocha", relatedProduct: "Iced Coffee / Mocha" },
          { rowNumber: 0, product: "Iced Coffee / Mocha", relatedProduct: "Hot Coffee / Mocha" },
        ],
        signatures: [
          { rowNumber: 0, product: "Iced Coffee / Mocha" },
          { rowNumber: 0, product: "Hot Coffee / Mocha" },
        ],
        pairings: [
          { rowNumber: 0, nameEn: "Mocha Duo", nameAr: "ثنائي الموكا", price: 160, discount: 20, isAvailable: true },
          { rowNumber: 0, nameEn: "Water Pack", nameAr: "عرض المياه", price: 35, discount: 0, isAvailable: true },
        ],
        pairingItems: [
          { rowNumber: 0, pairing: "Mocha Duo", product: "Hot Coffee / Mocha", quantity: 1 },
          { rowNumber: 0, pairing: "Mocha Duo", product: "Iced Coffee / Mocha", quantity: 1 },
          { rowNumber: 0, pairing: "Water Pack", product: "Water", quantity: 2 },
        ],
        popup: {
          rowNumber: 0,
          enabled: true,
          targetUrl: "https://brewsheet.example.com/promo",
          delaySeconds: 3,
          image: "images/popup.webp",
        },
      },
      freshPath
    );

    const parsedFresh = await MenuWorkbook.read(freshPath);
    const freshPlan = await MenuImporter.buildPlan(config.id, parsedFresh, workDir);
    assert(freshPlan.isSuccess, `Fresh plan failed: ${!freshPlan.isSuccess ? freshPlan.cause : ""}`);
    assert.equal(freshPlan.value.summary.totalDeletions, 0);
    await MenuImporter.executePlan(config.id, client.id, freshPlan.value);
    assert.equal(r2Store.size, 2);

    // 3. Export -> verify 100% lossless 0-change round-trip no-op!
    const expPath = path.join(workDir, "exported.xlsx");
    const exportedMenu = await MenuExporter.exportToFile(config.id, expPath);
    assert.equal(exportedMenu.categories.length, 2);
    assert.equal(exportedMenu.products.length, 3);
    assert.equal(exportedMenu.pairings.length, 2);
    assert(exportedMenu.popup?.enabled);

    const reparsedExp = await MenuWorkbook.read(expPath);
    const noopPlan = await MenuImporter.buildPlan(config.id, reparsedExp, workDir);
    assert(noopPlan.isSuccess);
    assert.equal(
      noopPlan.value.summary.hasChanges,
      false,
      `Expected 0-change round-trip, got ${JSON.stringify(noopPlan.value.summary)}`
    );

    // 4. Complex diff sync: category swap + reorder + 2-pass related to new product + price ID preserved + R2 image replace + delete popup
    const [catHot, catIced] = exportedMenu.categories;
    const [addonOat] = exportedMenu.addons;
    const hotMocha = exportedMenu.products.find((p) => p.name.ar === "موكا ساخن")!;
    const icedMocha = exportedMenu.products.find((p) => p.name.ar === "موكا بارد")!;
    const [pairDuo] = exportedMenu.pairings;
    const oldPriceId = hotMocha.prices[0].id;
    const oldKeys = [...r2Store.keys()];

    const editedPath = path.join(workDir, "edited.xlsx");
    await MenuWorkbook.write(
      {
        categories: [
          { rowNumber: 0, id: catIced.id, nameEn: "Hot Coffee", nameAr: "قهوة ساخنة" },
          { rowNumber: 0, id: catHot.id, nameEn: "Iced Coffee", nameAr: "قهوة باردة" },
        ],
        addons: [
          { rowNumber: 0, id: addonOat.id, nameEn: "Oat Milk", nameAr: "حليب شوفان", price: 35, isAvailable: true },
        ],
        products: [
          {
            rowNumber: 0,
            id: hotMocha.id,
            category: "Iced Coffee",
            nameEn: "Mocha",
            nameAr: "موكا ساخن",
            descriptionEn: "Updated desc",
            descriptionAr: "وصف محدث",
            isAvailable: true,
            badge: "top",
            image: "images/mocha2.jpg",
          },
          {
            rowNumber: 0,
            id: icedMocha.id,
            category: "Hot Coffee",
            nameEn: "Mocha",
            nameAr: "موكا بارد",
            descriptionEn: "Chilled mocha",
            descriptionAr: "موكا مثلج",
            isAvailable: true,
            badge: "new",
            image: "",
          },
          {
            rowNumber: 0,
            category: "Hot Coffee",
            nameEn: "Cookie",
            nameAr: "كوكي",
            descriptionEn: "Choco chip",
            descriptionAr: "شوكليت شيب",
            isAvailable: true,
            badge: null,
            image: "",
          },
        ],
        productPrices: [
          { rowNumber: 0, product: "Iced Coffee / Mocha", nameEn: null, nameAr: null, price: 85, discount: 10 },
          { rowNumber: 0, product: "Hot Coffee / Mocha", nameEn: "Regular", nameAr: "عادي", price: 90, discount: 0 },
          { rowNumber: 0, product: "Hot Coffee / Mocha", nameEn: "Large", nameAr: "كبير", price: 115, discount: 15 },
          { rowNumber: 0, product: "Cookie", nameEn: null, nameAr: null, price: 45, discount: 0 },
        ],
        productAddons: [
          { rowNumber: 0, product: "Iced Coffee / Mocha", addon: "Oat Milk", isBaristaWay: true },
        ],
        productRelated: [
          { rowNumber: 0, product: "Iced Coffee / Mocha", relatedProduct: "Cookie" },
          { rowNumber: 0, product: "Cookie", relatedProduct: "Iced Coffee / Mocha" },
        ],
        signatures: [{ rowNumber: 0, product: "Cookie" }],
        pairings: [
          { rowNumber: 0, id: pairDuo.id, nameEn: "Mocha & Cookie", nameAr: "موكا وكوكي", price: 115, discount: 15, isAvailable: true },
        ],
        pairingItems: [
          { rowNumber: 0, pairing: "Mocha & Cookie", product: "Iced Coffee / Mocha", quantity: 1 },
          { rowNumber: 0, pairing: "Mocha & Cookie", product: "Cookie", quantity: 1 },
        ],
        popup: null,
      },
      editedPath
    );

    const editPlan = await MenuImporter.buildPlan(
      config.id,
      await MenuWorkbook.read(editedPath),
      workDir
    );
    assert(editPlan.isSuccess, `Edit plan failed: ${!editPlan.isSuccess ? editPlan.cause : ""}`);
    assert(editPlan.value.summary.totalDeletions > 0);
    await MenuImporter.executePlan(config.id, client.id, editPlan.value);

    const afterEdit = await MenuExporter.loadCurrentMenu(config.id);
    const hotMochaAfter = afterEdit.products.find((p) => p.id === hotMocha.id)!;
    assert.equal(hotMochaAfter.prices[0].id, oldPriceId, "Price ID preserved");
    assert(hotMochaAfter.image?.endsWith(".jpg"));
    assert.equal(afterEdit.popup, null);
    assert.equal(r2Store.size, 1);
    assert(!oldKeys.includes([...r2Store.keys()][0]));

    // 5. Fail-fast validation check (0 DB writes)
    await writeFile(path.join(imgDir, "bad.svg"), "<svg/>");
    await writeFile(path.join(imgDir, "huge.png"), Buffer.alloc(MAX_IMAGE_UPLOAD_BYTES + 1));

    const badPath = path.join(workDir, "bad.xlsx");
    await MenuWorkbook.write(
      {
        categories: [{ rowNumber: 0, id: 99999, nameEn: "Ghost", nameAr: "شبح" }],
        addons: [{ rowNumber: 0, nameEn: "Milk", nameAr: "حليب", price: 10, isAvailable: true }],
        products: [
          {
            rowNumber: 0,
            category: "NoSuchCat",
            nameEn: "SelfRel",
            nameAr: "ذاتي",
            descriptionEn: "",
            descriptionAr: "",
            isAvailable: true,
            badge: "bad-badge",
            image: "images/bad.svg",
          },
          {
            rowNumber: 0,
            category: "",
            nameEn: "BigImg",
            nameAr: "كبير",
            descriptionEn: "",
            descriptionAr: "",
            isAvailable: true,
            badge: null,
            image: "images/huge.png",
          },
        ],
        productPrices: [
          { rowNumber: 0, product: "SelfRel", nameEn: null, nameAr: null, price: 50, discount: 60 },
        ],
        productAddons: [
          { rowNumber: 0, product: "SelfRel", addon: "NoSuchAddon", isBaristaWay: true },
        ],
        productRelated: [
          { rowNumber: 0, product: "SelfRel", relatedProduct: "SelfRel" },
        ],
        signatures: [{ rowNumber: 0, product: "GhostProduct" }],
        pairings: [{ rowNumber: 0, nameEn: "BadPair", nameAr: "سيئ", price: 50, discount: 60, isAvailable: true }],
        pairingItems: [{ rowNumber: 0, pairing: "BadPair", product: "BigImg", quantity: 1 }],
        popup: { rowNumber: 0, enabled: true, targetUrl: "javascript:alert(1)", delaySeconds: -1, image: "" },
      },
      badPath
    );

    const badPlan = await MenuImporter.buildPlan(
      config.id,
      await MenuWorkbook.read(badPath),
      workDir
    );
    assert(!badPlan.isSuccess);
    const errText = String(badPlan.cause);
    assert(errText.includes("does not exist in this client's menu"));
    assert(errText.includes("unknown category"));
    assert(errText.includes("unsupported image extension"));
    assert(errText.includes("exceeds 5 MB limit"));
    assert(errText.includes("cannot relate to itself"));
    assert(errText.includes("cannot set enabled=true without an image"));

    // Missing required tab throws MenuSheetError
    const brokenWb = new Workbook();
    brokenWb.addWorksheet("Random").addRow(["a"]);
    const brokenPath = path.join(workDir, "broken.xlsx");
    await brokenWb.xlsx.writeFile(brokenPath);
    await assert.rejects(() => MenuWorkbook.read(brokenPath), MenuSheetError);

    // 6. Real CLI subprocess smoke checks via backend/scripts/menu/index.ts
    const runCli = (args: string[]) =>
      spawnSync(
        process.execPath,
        [
          "--env-file-if-exists=.env",
          "--experimental-strip-types",
          "backend/scripts/menu/index.ts",
          ...args,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, DATABASE_URL: scopedUrl.toString() },
        }
      );

    assert.equal(runCli(["help"]).status, 0);
    const cliTpl = path.join(workDir, "cli-tpl.xlsx");
    assert.equal(runCli(["template", cliTpl]).status, 0);
    const cliExp = path.join(workDir, "cli-exp.xlsx");
    assert.equal(runCli(["export", client.id, cliExp]).status, 0);

    const dryNoop = runCli(["import", client.id, cliExp, "--dry-run"]);
    assert.equal(dryNoop.status, 0, dryNoop.stderr);
    assert(dryNoop.stdout.includes("already up to date"));

    // Blank template over existing menu -> deletions without --yes -> exit 207
    assert.equal(runCli(["import", client.id, cliTpl]).status, 207);
    // Invalid sheet -> exit 208
    assert.equal(runCli(["import", client.id, badPath]).status, 208);
    // Missing file -> exit 209
    assert.equal(
      runCli(["import", client.id, path.join(workDir, "nope.xlsx")]).status,
      209
    );

    console.log(
      "MENU_MODULAR_SHEET_VERIFIED_OK (tabs=10, blank_template=OK, hidden_ids=OK, dropdowns=OK, checkboxes=OK, roundtrip_noop=OK, diff_sync_r2=OK, fail_fast=OK, cli_exit_codes=OK)"
    );
  } finally {
    r2Client.send = origSend;
    await db.$client.end();
  }
} finally {
  await rm(workDir, { recursive: true, force: true }).catch(() => {});
  await adminClient
    .query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`)
    .catch(() => {});
  await adminClient.end().catch(() => {});
}
