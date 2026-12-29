import { randomUUID } from "node:crypto";
import { Result } from "../../../../common/returns.ts";
import {
  deleteObject,
  deleteObjects,
  extractKeyFromPublicUrl,
  uploadObject,
  type UploadedObject,
} from "../../../../lib/r2.ts";
import { IMAGE_MIME_EXTENSIONS } from "../../dtos/write/_lib.ts";

export class ProductImages {
  static async upload(
    clientId: string,
    productId: number,
    file: File
  ): Promise<UploadedObject> {
    const mime = file.type.toLowerCase();
    const ext = IMAGE_MIME_EXTENSIONS[mime] ?? "bin";
    const contentType = mime === "image/jpg" ? "image/jpeg" : mime;
    const key = `${clientId}/products/${productId}-${randomUUID().slice(0, 8)}.${ext}`;

    return uploadObject({
      key,
      body: Buffer.from(await file.arrayBuffer()),
      contentType,
      cacheControl: "public, max-age=31536000, immutable",
    });
  }

  static async replace<T>(
    clientId: string,
    productId: number,
    file: File,
    persistUrl: (
      url: string
    ) => Promise<Result<{ value: T; previousUrl: string | null }>>
  ): Promise<Result<T>> {
    const uploaded = await ProductImages.upload(clientId, productId, file);

    let persisted: Result<{ value: T; previousUrl: string | null }>;
    try {
      persisted = await persistUrl(uploaded.url);
    } catch (error) {
      await deleteObject(uploaded.key).catch(() => {});
      throw error;
    }

    if (!persisted.isSuccess) {
      await deleteObject(uploaded.key).catch(() => {});
      return persisted;
    }

    if (
      persisted.value.previousUrl !== null &&
      persisted.value.previousUrl !== uploaded.url
    ) {
      await ProductImages.delete(persisted.value.previousUrl);
    }

    return Result.ok(persisted.value.value);
  }

  static async delete(imageUrl: string | null): Promise<void> {
    if (!imageUrl) return;
    const key = extractKeyFromPublicUrl(imageUrl);
    if (!key) return;
    await deleteObject(key).catch(() => {});
  }

  static async deleteMany(
    imageUrls: readonly (string | null)[]
  ): Promise<void> {
    const keys = imageUrls
      .filter((url): url is string => url !== null && url.length > 0)
      .map((url) => extractKeyFromPublicUrl(url))
      .filter((key): key is string => key !== null);

    if (keys.length === 0) return;
    await deleteObjects(keys).catch(() => {});
  }
}
