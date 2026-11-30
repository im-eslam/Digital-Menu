import { serve } from "@hono/node-server";
import { app } from "./app.ts";
import { logger } from "./common/logger.ts";
import { env } from "./data/db.ts";
import { applyMigrations } from "./scripts/migrate.ts";

await applyMigrations();

serve({ fetch: app.fetch, port: env.port }, (info) => {
  logger.info(
    `API listening on http://localhost:${info.port} (${env.nodeEnv})`
  );
});
