import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { env } from "../util/env.ts";
import { logger } from "../util/logger.ts";

const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on("error", (error) => {
  logger.error({ err: error }, "Unexpected PostgreSQL pool error");
});

export const db = drizzle({ client: pool });
