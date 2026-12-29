import { randomUUID } from "node:crypto";
import { Result } from "../../../common/returns.ts";
import { db } from "../../../lib/db.ts";
import { logger } from "../../../lib/logger.ts";
import {
  deleteObject,
  extractKeyFromPublicUrl,
  uploadObject,
  type UploadedObject,
} from "../../../lib/r2.ts";
import type { MenuPopup } from "../../../models/menu-popups.ts";
import { MenuConfigRepository } from "../../../repositories/menu-config.ts";
import {
  MenuPopupRepository,
  type UpdateMenuPopupPatch,
} from "../../../repositories/menu-popups.ts";
import { toMenuPopup, type MenuPopupDto } from "../dtos/read/popup.ts";
import { IMAGE_MIME_EXTENSIONS } from "../dtos/write/_lib.ts";
import type { UpdateMenuPopupInput } from "../dtos/write/popup.ts";
import { MenuConfigErrors } from "../errors/config.ts";
import { MenuPopupErrors } from "../errors/popup.ts";

class PopupImages {
  static async upload(clientId: string, file: File): Promise<UploadedObject> {
    const mime = file.type.toLowerCase();
    const ext = IMAGE_MIME_EXTENSIONS[mime] ?? "bin";
    const contentType = mime === "image/jpg" ? "image/jpeg" : mime;
    const key = `${clientId}/popup-${randomUUID().slice(0, 8)}.${ext}`;

    return uploadObject({
      key,
      body: Buffer.from(await file.arrayBuffer()),
      contentType,
      cacheControl: "public, max-age=31536000, immutable",
    });
  }

  static async deleteKey(
    key: string,
    message = "Failed to delete popup image from R2"
  ): Promise<void> {
    await deleteObject(key).catch((err: unknown) => {
      logger.warn({ err, key }, message);
    });
  }

  static async deleteByUrl(imageUrl: string | null): Promise<void> {
    if (!imageUrl) return;
    const key = extractKeyFromPublicUrl(imageUrl);
    if (!key) return;
    await PopupImages.deleteKey(key);
  }
}

export class MenuPopupService {
  static async get(configId: number): Promise<Result<MenuPopupDto | null>> {
    const popup = await MenuPopupRepository.getByConfig(configId);
    return Result.ok(popup ? toMenuPopup(popup) : null);
  }

  static async update(
    configId: number,
    input: UpdateMenuPopupInput
  ): Promise<Result<MenuPopupDto>> {
    return db.transaction(async (tx) => {
      const current = await MenuPopupRepository.getByConfig(configId, tx);
      if (!current) {
        const enabled = input.enabled ?? false;
        if (enabled) {
          return Result.fail(
            MenuPopupErrors.PopupImageRequired,
            `cannot enable popup without image for configId=${configId}`
          );
        }

        const created = await MenuPopupRepository.insert(
          {
            configId,
            enabled,
            image: null,
            targetUrl: input.targetUrl ?? null,
            delaySeconds: input.delaySeconds ?? 1,
          },
          tx
        );
        await MenuConfigRepository.touch(configId, tx);
        return Result.ok(toMenuPopup(created));
      }

      const nextEnabled = input.enabled ?? current.enabled;
      if (nextEnabled && current.image === null) {
        return Result.fail(
          MenuPopupErrors.PopupImageRequired,
          `cannot enable popup without image for configId=${configId}`
        );
      }

      const patch = MenuPopupService.buildPatch(current, input);
      if (Object.keys(patch).length === 0) {
        return Result.ok(toMenuPopup(current));
      }

      const updated = await MenuPopupRepository.update(configId, patch, tx);
      if (!updated) {
        return Result.fail(
          MenuConfigErrors.MenuNotFound,
          `popup vanished during update for configId=${configId}`
        );
      }

      await MenuConfigRepository.touch(configId, tx);
      return Result.ok(toMenuPopup(updated));
    });
  }

  static async delete(configId: number): Promise<Result<void>> {
    const deletedImage = await db.transaction(
      async (tx): Promise<Result<string | null>> => {
        const current = await MenuPopupRepository.getByConfig(configId, tx);
        if (!current) return Result.ok(null);

        await MenuPopupRepository.delete(configId, tx);
        await MenuConfigRepository.touch(configId, tx);
        return Result.ok(current.image);
      }
    );

    if (!deletedImage.isSuccess) return deletedImage;

    await PopupImages.deleteByUrl(deletedImage.value);
    return Result.ok();
  }

  static async uploadImage(
    configId: number,
    clientId: string,
    file: File
  ): Promise<Result<MenuPopupDto>> {
    const uploaded = await PopupImages.upload(clientId, file);

    let saved: Result<{ dto: MenuPopupDto; previousUrl: string | null }>;
    try {
      saved = await db.transaction(async (tx) => {
        const stillHasConfig = await MenuConfigRepository.exists(configId, tx);
        if (!stillHasConfig) {
          return Result.fail(
            MenuConfigErrors.MenuNotFound,
            `menu config vanished before popup image update for configId=${configId}`
          );
        }

        const current = await MenuPopupRepository.getByConfig(configId, tx);
        const row = current
          ? await MenuPopupRepository.update(
              configId,
              { image: uploaded.url },
              tx
            )
          : await MenuPopupRepository.insert(
              { configId, image: uploaded.url },
              tx
            );

        if (!row) {
          return Result.fail(
            MenuConfigErrors.MenuNotFound,
            `popup vanished during image update for configId=${configId}`
          );
        }

        await MenuConfigRepository.touch(configId, tx);
        return Result.ok({
          dto: toMenuPopup(row),
          previousUrl: current?.image ?? null,
        });
      });
    } catch (error) {
      await PopupImages.deleteKey(
        uploaded.key,
        "Failed to roll back R2 upload"
      );
      throw error;
    }

    if (!saved.isSuccess) {
      await PopupImages.deleteKey(
        uploaded.key,
        "Failed to roll back R2 upload"
      );
      return saved;
    }

    if (saved.value.previousUrl && saved.value.previousUrl !== uploaded.url) {
      await PopupImages.deleteByUrl(saved.value.previousUrl);
    }

    return Result.ok(saved.value.dto);
  }

  static async deleteImage(configId: number): Promise<Result<void>> {
    const deletedImage = await db.transaction(
      async (tx): Promise<Result<string | null>> => {
        const current = await MenuPopupRepository.getByConfig(configId, tx);
        if (!current || current.image === null) return Result.ok(null);

        await MenuPopupRepository.update(
          configId,
          { image: null, enabled: false },
          tx
        );
        await MenuConfigRepository.touch(configId, tx);
        return Result.ok(current.image);
      }
    );

    if (!deletedImage.isSuccess) return deletedImage;

    await PopupImages.deleteByUrl(deletedImage.value);
    return Result.ok();
  }

  private static buildPatch(
    current: MenuPopup,
    input: UpdateMenuPopupInput
  ): UpdateMenuPopupPatch {
    const patch: UpdateMenuPopupPatch = {};
    if (input.enabled !== undefined && input.enabled !== current.enabled) {
      patch.enabled = input.enabled;
    }
    if (
      input.targetUrl !== undefined &&
      input.targetUrl !== current.targetUrl
    ) {
      patch.targetUrl = input.targetUrl;
    }
    if (
      input.delaySeconds !== undefined &&
      input.delaySeconds !== current.delaySeconds
    ) {
      patch.delaySeconds = input.delaySeconds;
    }
    return patch;
  }
}
