import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { env } from "./env.ts";

export const r2Client = new S3Client({
  region: "auto",
  endpoint: env.r2Endpoint,
  credentials: {
    accessKeyId: env.r2AccessKeyId,
    secretAccessKey: env.r2SecretAccessKey,
  },
});

export async function uploadImage(
  key: string,
  buffer: Buffer,
  mimeType: string
): Promise<string> {
  await r2Client.send(
    new PutObjectCommand({
      Bucket: env.r2BucketName,
      Key: key,
      Body: buffer,
      ContentType: mimeType,
    })
  );

  return `${env.r2PublicUrl}/${key}`;
}
