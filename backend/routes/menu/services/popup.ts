import { randomUUID } from "node:crypto";
import { Result } from "../../../common/returns.ts";
import { db } from "../../../lib/db.ts";
import {
  deleteObject,
  extractKeyFromPublicUrl,
  uploadObject,
  type UploadedObject,
} from "../../../lib/r2.ts";
import { MenuConfigRepository } from "../../../repositories/menu/config.ts";
import {
  MenuPopupRepository,
  type UpdateMenuPopupPatch,
} from "../../../repositories/menu/popups.ts";
import { toMenuPopup, type MenuPopupDto } from "../dtos/read/popup.ts";
import { IMAGE_MIME_EXTENSIONS } from "../dtos/write/_helpers.ts";
import type { UpdateMenuPopupInput } from "../dtos/write/popup.ts";
import { MenuPopupErrors } from "../errors/popup.ts";

export class MenuPopupService {
  static async get(clientId: string): Promise<Result<MenuPopupDto | null>> {
    const [hasConfig, popup] = await Promise.all([
      MenuConfigRepository.exists(clientId),
      MenuPopupRepository.getByConfig(clientId),
    ]);
    if (!hasConfig) {
      return Result.fail(
        MenuPopupErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    return Result.ok(popup ? toMenuPopup(popup) : null);
  }

  static async update(
    clientId: string,
    input: UpdateMenuPopupInput
  ): Promise<Result<MenuPopupDto>> {
    return db.transaction(async (tx) => {
      const hasConfig = await MenuConfigRepository.exists(clientId, tx);
      if (!hasConfig) {
        return Result.fail(
          MenuPopupErrors.MenuNotFound,
          `menu config not found for clientId=${clientId}`
        );
      }

      const current = await MenuPopupRepository.getByConfig(clientId, tx);
      if (!current) {
        const enabled = input.enabled ?? false;
        if (enabled) {
          return Result.fail(
            MenuPopupErrors.PopupImageRequired,
            `cannot enable popup without image for clientId=${clientId}`
          );
        }

        const created = await MenuPopupRepository.insert(
          {
            configId: clientId,
            enabled,
            image: null,
            targetUrl: input.targetUrl ?? null,
            delaySeconds: input.delaySeconds ?? 1,
          },
          tx
        );
        await MenuConfigRepository.touch(clientId, tx);
        return Result.ok(toMenuPopup(created));
      }

      const nextEnabled = input.enabled ?? current.enabled;
      if (nextEnabled && current.image === null) {
        return Result.fail(
          MenuPopupErrors.PopupImageRequired,
          `cannot enable popup without image for clientId=${clientId}`
        );
      }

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

      if (Object.keys(patch).length === 0) {
        return Result.ok(toMenuPopup(current));
      }

      const updated = await MenuPopupRepository.update(clientId, patch, tx);
      if (!updated) {
        return Result.fail(
          MenuPopupErrors.MenuNotFound,
          `popup vanished during update for clientId=${clientId}`
        );
      }

      await MenuConfigRepository.touch(clientId, tx);
      return Result.ok(toMenuPopup(updated));
    });
  }

  static async delete(clientId: string): Promise<Result<void>> {
    const deletedImage = await db.transaction(
      async (tx): Promise<Result<string | null>> => {
        const hasConfig = await MenuConfigRepository.exists(clientId, tx);
        if (!hasConfig) {
          return Result.fail(
            MenuPopupErrors.MenuNotFound,
            `menu config not found for clientId=${clientId}`
          );
        }

        const current = await MenuPopupRepository.getByConfig(clientId, tx);
        if (!current) {
          return Result.ok(null);
        }

        await MenuPopupRepository.delete(clientId, tx);
        await MenuConfigRepository.touch(clientId, tx);
        return Result.ok(current.image);
      }
    );

    if (!deletedImage.isSuccess) return deletedImage;

    await PopupImages.deleteUrl(deletedImage.value);
    return Result.ok();
  }

  static async uploadImage(
    clientId: string,
    file: File
  ): Promise<Result<MenuPopupDto>> {
    const hasConfig = await MenuConfigRepository.exists(clientId);
    if (!hasConfig) {
      return Result.fail(
        MenuPopupErrors.MenuNotFound,
        `menu config not found for clientId=${clientId}`
      );
    }

    const uploaded = await PopupImages.upload(clientId, file);

    let txOutcome: Result<{ dto: MenuPopupDto; oldImage: string | null }>;
    try {
      txOutcome = await db.transaction(
        async (
          tx
        ): Promise<Result<{ dto: MenuPopupDto; oldImage: string | null }>> => {
          const stillHasConfig = await MenuConfigRepository.exists(
            clientId,
            tx
          );
          if (!stillHasConfig) {
            return Result.fail(
              MenuPopupErrors.MenuNotFound,
              `menu config vanished before popup image update for clientId=${clientId}`
            );
          }

          const current = await MenuPopupRepository.getByConfig(clientId, tx);
          const saved = current
            ? await MenuPopupRepository.update(
                clientId,
                { image: uploaded.url },
                tx
              )
            : await MenuPopupRepository.insert(
                { configId: clientId, image: uploaded.url },
                tx
              );

          if (!saved) {
            return Result.fail(
              MenuPopupErrors.MenuNotFound,
              `popup vanished during image update for clientId=${clientId}`
            );
          }

          await MenuConfigRepository.touch(clientId, tx);
          return Result.ok({
            dto: toMenuPopup(saved),
            oldImage: current?.image ?? null,
          });
        }
      );
    } catch (error) {
      await PopupImages.deleteKey(uploaded.key);
      throw error;
    }

    if (!txOutcome.isSuccess) {
      await PopupImages.deleteKey(uploaded.key);
      return txOutcome;
    }

    if (txOutcome.value.oldImage && txOutcome.value.oldImage !== uploaded.url) {
      await PopupImages.deleteUrl(txOutcome.value.oldImage);
    }

    return Result.ok(txOutcome.value.dto);
  }

  static async deleteImage(clientId: string): Promise<Result<void>> {
    const deletedImage = await db.transaction(
      async (tx): Promise<Result<string | null>> => {
        const hasConfig = await MenuConfigRepository.exists(clientId, tx);
        if (!hasConfig) {
          return Result.fail(
            MenuPopupErrors.MenuNotFound,
            `menu config not found for clientId=${clientId}`
          );
        }

        const current = await MenuPopupRepository.getByConfig(clientId, tx);
        if (!current || current.image === null) {
          return Result.ok(null);
        }

        await MenuPopupRepository.update(
          clientId,
          { image: null, enabled: false },
          tx
        );
        await MenuConfigRepository.touch(clientId, tx);
        return Result.ok(current.image);
      }
    );

    if (!deletedImage.isSuccess) return deletedImage;

    await PopupImages.deleteUrl(deletedImage.value);
    return Result.ok();
  }
}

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

  static async deleteUrl(imageUrl: string | null): Promise<void> {
    if (!imageUrl) return;
    const key = extractKeyFromPublicUrl(imageUrl);
    if (!key) return;
    await deleteObject(key).catch(() => {});
  }

  static async deleteKey(key: string): Promise<void> {
    await deleteObject(key).catch(() => {});
  }
}
