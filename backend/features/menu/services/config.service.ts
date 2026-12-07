import { fail, ok, type Result } from "../../../common/results.ts";
import { db } from "../../../db.ts";
import { uploadImage } from "../../../util/r2.ts";
import type { MenuConfigDto } from "../dtos/menu-read-dto.ts";
import type { UpdateConfigInput } from "../dtos/menu-write-dto.ts";
import { MenuErrors } from "../errors.ts";
import { convertToWebp } from "./helpers.ts";
import { MenuRepository, type ConfigRow } from "./repository.ts";

const POPUP_IMAGE_MAX_DIMENSION = 1200;

export class MenuConfigService {
  static async getConfig(clientId: string): Promise<Result<MenuConfigDto>> {
    const config = await MenuRepository.findConfig(clientId);
    if (!config) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientId}`
      );
    }
    return ok(MenuConfigService.toConfigDto(config));
  }

  static async updateConfig(
    clientId: string,
    input: UpdateConfigInput
  ): Promise<Result<MenuConfigDto>> {
    return db.transaction(async (tx) => {
      const current = await MenuRepository.findConfig(clientId, tx);
      if (!current) {
        return fail(
          MenuErrors.MenuNotFound,
          `menu config not found for client ${clientId}`
        );
      }

      const normalizedPopupImage =
        input.popupImage !== undefined
          ? input.popupImage === ""
            ? null
            : input.popupImage
          : undefined;

      const nextPopupImage =
        normalizedPopupImage !== undefined
          ? normalizedPopupImage
          : current.popupImage;
      const nextPopupEnabled = input.popupEnabled ?? current.popupEnabled;

      if (
        nextPopupEnabled &&
        (!nextPopupImage || nextPopupImage.trim() === "")
      ) {
        return fail(
          MenuErrors.PopupImageRequired,
          `cannot enable popup without popupImage for client ${clientId}`
        );
      }

      const updated = await MenuRepository.updateConfig(
        clientId,
        {
          currency: input.currency,
          popupEnabled: input.popupEnabled,
          popupImage: normalizedPopupImage,
          popupDelaySeconds: input.popupDelaySeconds,
        },
        tx
      );
      if (!updated) {
        return fail(
          MenuErrors.MenuNotFound,
          `menu config vanished for client ${clientId}`
        );
      }

      return ok(MenuConfigService.toConfigDto(updated));
    });
  }

  static async uploadConfigImage(
    clientId: string,
    file: File
  ): Promise<Result<MenuConfigDto>> {
    const current = await MenuRepository.findConfig(clientId);
    if (!current) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config not found for client ${clientId}`
      );
    }

    const converted = await convertToWebp(file, POPUP_IMAGE_MAX_DIMENSION);
    if (!converted.isSuccess) {
      return converted;
    }

    const publicUrl = await uploadImage(
      `${clientId}/popup.webp`,
      converted.value,
      "image/webp"
    );

    const updated = await MenuRepository.updateConfig(clientId, {
      popupImage: publicUrl,
    });
    if (!updated) {
      return fail(
        MenuErrors.MenuNotFound,
        `menu config vanished for client ${clientId}`
      );
    }

    return ok(MenuConfigService.toConfigDto(updated));
  }

  private static toConfigDto(row: ConfigRow): MenuConfigDto {
    return {
      currency: row.currency,
      popupEnabled: row.popupEnabled,
      popupImage: row.popupImage,
      popupDelaySeconds: row.popupDelaySeconds,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
