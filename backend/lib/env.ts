import { z } from "zod";

const NODE_ENVS = ["development", "test", "production"] as const;

const envSchema = z.object({
  NODE_ENV: z.enum(NODE_ENVS).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  TRUST_PROXY: z.stringbool().default(false),
  DATABASE_URL: z.string().trim().min(1, "is required"),
  JWT_SECRET: z.string().trim().min(32, "must be at least 32 characters"),
  CORS_ORIGINS: z
    .string()
    .trim()
    .min(1, "is required")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean)
    ),
  R2_ENDPOINT: z.string().trim().min(1, "is required"),
  R2_ACCESS_KEY_ID: z.string().trim().min(1, "is required"),
  R2_SECRET_ACCESS_KEY: z.string().trim().min(1, "is required"),
  R2_BUCKET_NAME: z.string().trim().min(1, "is required"),
  R2_PUBLIC_URL: z
    .string()
    .trim()
    .min(1, "is required")
    .transform((value) => value.replace(/\/+$/, "")),
});

const result = envSchema.safeParse(process.env);
if (!result.success) {
  const details = result.error.issues
    .map((issue) => `  ${issue.path.join(".")} ${issue.message}`)
    .join("\n");
  throw new Error(`Invalid environment configuration:\n${details}`);
}

export const env = {
  nodeEnv: result.data.NODE_ENV,
  port: result.data.PORT,
  trustProxy: result.data.TRUST_PROXY,
  databaseUrl: result.data.DATABASE_URL,
  jwtSecret: result.data.JWT_SECRET,
  corsOrigins: result.data.CORS_ORIGINS,
  r2Endpoint: result.data.R2_ENDPOINT,
  r2AccessKeyId: result.data.R2_ACCESS_KEY_ID,
  r2SecretAccessKey: result.data.R2_SECRET_ACCESS_KEY,
  r2BucketName: result.data.R2_BUCKET_NAME,
  r2PublicUrl: result.data.R2_PUBLIC_URL,
};
