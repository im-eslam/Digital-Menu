import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { env } from "./env.ts";
import { logger } from "./logger.ts";

setDefaultAutoSelectFamilyAttemptTimeout(2_000);

const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on("error", (error) => {
  // Required so an unhandled 'error' event on an idle client doesn't crash the process.
  // This is the one place in the app with no request Context, so it can't go through
  // common/controller.ts's handleResult/logError like every other error path does.
  logger.error({ err: error }, "Unexpected PostgreSQL pool error");
});

export const db = drizzle({ client: pool });
