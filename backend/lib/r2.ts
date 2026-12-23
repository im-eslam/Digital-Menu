import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { env } from "./env.ts";

const DELETE_BATCH_LIMIT = 1000;

export const r2Client = new S3Client({
  region: "auto",
  endpoint: env.r2Endpoint,
  credentials: {
    accessKeyId: env.r2AccessKeyId,
    secretAccessKey: env.r2SecretAccessKey,
  },
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});

export interface UploadObjectInput {
  readonly key: string;
  readonly body: Buffer | Uint8Array;
  readonly contentType: string;
  readonly cacheControl?: string;
}

export interface UploadedObject {
  readonly key: string;
  readonly url: string;
  readonly etag: string | null;
}

export interface R2ObjectMetadata {
  readonly key: string;
  readonly contentType: string | null;
  readonly contentLength: number | null;
  readonly etag: string | null;
  readonly lastModified: Date | null;
}

export interface R2Object extends R2ObjectMetadata {
  readonly body: Buffer;
}

export interface R2ObjectSummary {
  readonly key: string;
  readonly url: string;
  readonly size: number;
  readonly etag: string | null;
  readonly lastModified: Date | null;
}

export interface ListObjectsOptions {
  readonly prefix?: string;
  readonly maxKeys?: number;
  readonly continuationToken?: string;
}

export interface ListObjectsResult {
  readonly items: readonly R2ObjectSummary[];
  readonly nextContinuationToken: string | null;
  readonly isTruncated: boolean;
}

function normalizeKey(rawKey: string): string {
  const key = rawKey.trim().replace(/^\/+/, "");
  if (key.length === 0) {
    throw new Error("R2 object key must not be empty");
  }
  return key;
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const record = error as {
    name?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };

  return (
    record.name === "NotFound" ||
    record.name === "NoSuchKey" ||
    record.$metadata?.httpStatusCode === 404
  );
}

export function getPublicUrl(key: string): string {
  return `${env.r2PublicUrl}/${normalizeKey(key)}`;
}

export function extractKeyFromPublicUrl(url: string): string | null {
  const prefix = `${env.r2PublicUrl}/`;
  if (!url.startsWith(prefix)) {
    return null;
  }
  const key = url.slice(prefix.length).replace(/^\/+/, "");
  return key.length > 0 ? key : null;
}

export async function uploadObject(
  input: UploadObjectInput
): Promise<UploadedObject> {
  const key = normalizeKey(input.key);
  const response = await r2Client.send(
    new PutObjectCommand({
      Bucket: env.r2BucketName,
      Key: key,
      Body: input.body,
      ContentType: input.contentType,
      CacheControl: input.cacheControl,
    })
  );

  return {
    key,
    url: getPublicUrl(key),
    etag: response.ETag ?? null,
  };
}

export async function getObject(rawKey: string): Promise<R2Object | null> {
  const key = normalizeKey(rawKey);
  try {
    const response = await r2Client.send(
      new GetObjectCommand({
        Bucket: env.r2BucketName,
        Key: key,
      })
    );

    const bytes = response.Body
      ? await response.Body.transformToByteArray()
      : new Uint8Array();

    return {
      key,
      body: Buffer.from(bytes),
      contentType: response.ContentType ?? null,
      contentLength: response.ContentLength ?? bytes.byteLength,
      etag: response.ETag ?? null,
      lastModified: response.LastModified ?? null,
    };
  } catch (error) {
    if (isNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

export async function headObject(
  rawKey: string
): Promise<R2ObjectMetadata | null> {
  const key = normalizeKey(rawKey);
  try {
    const response = await r2Client.send(
      new HeadObjectCommand({
        Bucket: env.r2BucketName,
        Key: key,
      })
    );

    return {
      key,
      contentType: response.ContentType ?? null,
      contentLength: response.ContentLength ?? null,
      etag: response.ETag ?? null,
      lastModified: response.LastModified ?? null,
    };
  } catch (error) {
    if (isNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

export async function objectExists(rawKey: string): Promise<boolean> {
  return (await headObject(rawKey)) !== null;
}

export async function listObjects(
  options?: ListObjectsOptions
): Promise<ListObjectsResult> {
  const prefix = options?.prefix?.trim().replace(/^\/+/, "");
  const response = await r2Client.send(
    new ListObjectsV2Command({
      Bucket: env.r2BucketName,
      Prefix: prefix || undefined,
      MaxKeys: options?.maxKeys,
      ContinuationToken: options?.continuationToken,
    })
  );

  const items: R2ObjectSummary[] = [];
  for (const item of response.Contents ?? []) {
    if (!item.Key) continue;
    items.push({
      key: item.Key,
      url: getPublicUrl(item.Key),
      size: item.Size ?? 0,
      etag: item.ETag ?? null,
      lastModified: item.LastModified ?? null,
    });
  }

  return {
    items,
    nextContinuationToken: response.NextContinuationToken ?? null,
    isTruncated: response.IsTruncated ?? false,
  };
}

export async function deleteObject(rawKey: string): Promise<void> {
  const key = normalizeKey(rawKey);
  await r2Client.send(
    new DeleteObjectCommand({
      Bucket: env.r2BucketName,
      Key: key,
    })
  );
}

export async function deleteObjects(keys: readonly string[]): Promise<number> {
  const uniqueKeys = [
    ...new Set(
      keys.map((raw) => raw.trim().replace(/^\/+/, "")).filter(Boolean)
    ),
  ];
  if (uniqueKeys.length === 0) return 0;

  let deleted = 0;
  for (let i = 0; i < uniqueKeys.length; i += DELETE_BATCH_LIMIT) {
    const batch = uniqueKeys.slice(i, i + DELETE_BATCH_LIMIT);
    const response = await r2Client.send(
      new DeleteObjectsCommand({
        Bucket: env.r2BucketName,
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: false,
        },
      })
    );
    deleted += response.Deleted?.length ?? 0;
  }

  return deleted;
}

export async function deletePrefix(rawPrefix: string): Promise<number> {
  const prefix = normalizeKey(rawPrefix);
  let totalDeleted = 0;
  let continuationToken: string | undefined;

  do {
    const page = await listObjects({ prefix, continuationToken });
    if (page.items.length > 0) {
      totalDeleted += await deleteObjects(page.items.map((item) => item.key));
    }
    continuationToken = page.nextContinuationToken ?? undefined;
  } while (continuationToken !== undefined);

  return totalDeleted;
}
