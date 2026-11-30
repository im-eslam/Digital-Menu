import fs from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { logger } from "../common/logger.ts";
import { schema } from "./schema.ts";

if (fs.existsSync(".env")) {
  process.loadEnvFile(".env");
}

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error("ERROR: DATABASE_URL is missing in .env");
  process.exit(1);
}

const isProduction = process.env.NODE_ENV === "production";

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProduction,
  port: Number(process.env.PORT ?? 3000),
  databaseUrl,
  corsOrigins: (
    process.env.CORS_ORIGINS ?? "http://localhost:5173,http://localhost:4173"
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  cookieSecure:
    process.env.COOKIE_SECURE === undefined
      ? isProduction
      : process.env.COOKIE_SECURE === "1",
} as const;

export const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on("error", (error) => {
  logger.error("Unexpected PostgreSQL pool error", { message: error.message });
});

export const db = drizzle({
  client: pool,
  schema,
});
