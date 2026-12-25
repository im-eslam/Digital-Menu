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
import { MenuConfigRepository } from "../../../repositories/menu/config.ts";
import {
  MenuPopupRepository,
  type UpdateMenuPopupPatch,
} from "../../../repositories/menu/popups.ts";
import { toMenuPopup, type MenuPopupDto } from "../dtos/read/popup.ts";
import type { UpdateMenuPopupInput } from "../dtos/write/popup.ts";
import { MenuPopupErrors, MenuPopupFieldErrors } from "../errors/popup.ts";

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
    const txOutcome = await db.transaction(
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

    if (!txOutcome.isSuccess) return txOutcome;

    await PopupImageStorage.deleteAfterCommit(txOutcome.value);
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

    const verified = await PopupImageStorage.verifyFile(file);
    if (!verified.isSuccess) return verified;

    const uploaded = await PopupImageStorage.upload(clientId, verified.value);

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
      await PopupImageStorage.rollbackObject(uploaded.key);
      throw error;
    }

    if (!txOutcome.isSuccess) {
      await PopupImageStorage.rollbackObject(uploaded.key);
      return txOutcome;
    }

    if (txOutcome.value.oldImage !== uploaded.url) {
      await PopupImageStorage.deleteAfterCommit(txOutcome.value.oldImage);
    }
    return Result.ok(txOutcome.value.dto);
  }

  static async deleteImage(clientId: string): Promise<Result<void>> {
    const txOutcome = await db.transaction(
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

    if (!txOutcome.isSuccess) return txOutcome;

    await PopupImageStorage.deleteAfterCommit(txOutcome.value);
    return Result.ok();
  }
}

class PopupImageStorage {
  private static readonly PNG_MAGIC = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  private static readonly GIF87A_MAGIC = Buffer.from("GIF87a");
  private static readonly GIF89A_MAGIC = Buffer.from("GIF89a");
  private static readonly RIFF_MAGIC = Buffer.from("RIFF");
  private static readonly WEBP_MAGIC = Buffer.from("WEBP");
  private static readonly FTYP_MAGIC = Buffer.from("ftyp");

  static async verifyFile(
    file: File
  ): Promise<Result<{ buffer: Buffer; ext: string; contentType: string }>> {
    const buffer = Buffer.from(await file.arrayBuffer());
    const detected = PopupImageStorage.detectFormat(buffer);
    const declaredMime =
      file.type.toLowerCase() === "image/jpg"
        ? "image/jpeg"
        : file.type.toLowerCase();

    if (!detected || detected.contentType !== declaredMime) {
      return Result.fail(
        MenuPopupFieldErrors.ImageInvalidType,
        "invalid popup image content or MIME mismatch"
      );
    }

    return Result.ok({ buffer, ...detected });
  }

  static async upload(
    clientId: string,
    verified: { buffer: Buffer; ext: string; contentType: string }
  ): Promise<UploadedObject> {
    const shortId = randomUUID().slice(0, 8);
    const key = `${clientId}/popup-${shortId}.${verified.ext}`;
    return uploadObject({
      key,
      body: verified.buffer,
      contentType: verified.contentType,
      cacheControl: "public, max-age=31536000, immutable",
    });
  }

  static async rollbackObject(key: string): Promise<void> {
    await deleteObject(key).catch(() => {});
  }

  static async deleteAfterCommit(imageUrl: string | null): Promise<void> {
    if (!imageUrl) return;
    const key = extractKeyFromPublicUrl(imageUrl);
    if (!key) return;

    await deleteObject(key).catch((err) =>
      logger.warn({ err, key }, "Failed to delete popup R2 image")
    );
  }

  private static detectFormat(
    buf: Buffer
  ): { ext: string; contentType: string } | null {
    if (
      buf.length >= 3 &&
      buf[0] === 0xff &&
      buf[1] === 0xd8 &&
      buf[2] === 0xff
    ) {
      return { ext: "jpg", contentType: "image/jpeg" };
    }

    if (
      buf.length >= 8 &&
      buf.subarray(0, 8).equals(PopupImageStorage.PNG_MAGIC)
    ) {
      return { ext: "png", contentType: "image/png" };
    }

    if (
      buf.length >= 6 &&
      (buf.subarray(0, 6).equals(PopupImageStorage.GIF87A_MAGIC) ||
        buf.subarray(0, 6).equals(PopupImageStorage.GIF89A_MAGIC))
    ) {
      return { ext: "gif", contentType: "image/gif" };
    }

    if (
      buf.length >= 12 &&
      buf.subarray(0, 4).equals(PopupImageStorage.RIFF_MAGIC) &&
      buf.subarray(8, 12).equals(PopupImageStorage.WEBP_MAGIC)
    ) {
      return { ext: "webp", contentType: "image/webp" };
    }

    if (
      buf.length >= 12 &&
      buf.subarray(4, 8).equals(PopupImageStorage.FTYP_MAGIC)
    ) {
      const rawSize = buf.readUInt32BE(0);
      const boxEnd = Math.min(buf.length, rawSize >= 12 ? rawSize : buf.length);
      const major = buf.subarray(8, 12).toString("ascii");
      if (major === "avif" || major === "avis") {
        return { ext: "avif", contentType: "image/avif" };
      }
      for (let offset = 16; offset + 4 <= boxEnd; offset += 4) {
        const brand = buf.subarray(offset, offset + 4).toString("ascii");
        if (brand === "avif" || brand === "avis") {
          return { ext: "avif", contentType: "image/avif" };
        }
      }
    }

    return null;
  }
}
