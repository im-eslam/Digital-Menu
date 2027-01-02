import type { Result } from "../../common/returns.ts";
import { MenuAddonService } from "../../routes/menu/services/addons.ts";
import { MenuCategoryService } from "../../routes/menu/services/categories.ts";
import { MenuPairingService } from "../../routes/menu/services/pairings.ts";
import { MenuPopupService } from "../../routes/menu/services/popup.ts";
import { MenuProductService } from "../../routes/menu/services/products.ts";
import { MenuSignatureService } from "../../routes/menu/services/signatures.ts";
import { MenuSheetMapper, type ExportableMenuData } from "./mapper.ts";
import { MenuWorkbook } from "./sheet.ts";

export class MenuExporter {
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
      categories: MenuExporter.unwrap(categories, "load categories"),
      addons: MenuExporter.unwrap(addons, "load addons"),
      products: MenuExporter.unwrap(products, "load products"),
      signatures: MenuExporter.unwrap(signatures, "load signatures"),
      pairings: MenuExporter.unwrap(pairings, "load pairings"),
      popup: MenuExporter.unwrap(popup, "load popup"),
    };
  }

  static async exportToFile(
    configId: number,
    filePath: string
  ): Promise<ExportableMenuData> {
    const menu = await MenuExporter.loadCurrentMenu(configId);
    const sheetData = MenuSheetMapper.toSheetData(menu);
    await MenuWorkbook.write(sheetData, filePath);
    return menu;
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
