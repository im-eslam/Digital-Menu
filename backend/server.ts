import { serve } from "@hono/node-server";
import { app } from "./app.ts";
import { db } from "./lib/db.ts";
import { env } from "./lib/env.ts";
import { logger } from "./lib/logger.ts";

const server = serve({ fetch: app.fetch, port: env.port }, (info) => {
  logger.info({ port: info.port }, "API listening");
});

let shuttingDown = false;

function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;

  server.close((err) => {
    if (err) {
      logger.error({ err }, "Error during server shutdown");
    }

    db.$client
      .end()
      .then(() => {
        process.exit(err ? 1 : 0);
      })
      .catch((poolErr: unknown) => {
        logger.error({ err: poolErr }, "Error closing PostgreSQL pool");
        process.exit(1);
      });
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
