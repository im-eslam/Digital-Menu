import { fail, ok, type Result } from "../../../common/result.ts";
import { db } from "../../../lib/db.ts";
import { uploadImage } from "../../../lib/r2.ts";
import type { MenuConfigDto } from "../dtos/menu-read-dto.ts";
import type { UpdateConfigInput } from "../dtos/menu-write-dto.ts";
import { MenuErrors } from "../errors.ts";
import { MenuRepository, type ConfigRow } from "./repository.ts";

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

    const publicUrl = await uploadImage(
      `${clientId}/popup`,
      Buffer.from(await file.arrayBuffer()),
      file.type.toLowerCase()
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
