import { serve } from "@hono/node-server";
import { app } from "./app.ts";
import { env } from "./lib/env.ts";
import { logger } from "./lib/logger.ts";

const server = serve({ fetch: app.fetch, port: env.port }, (info) => {
  logger.info({ port: info.port }, "API listening");
});

process.on("SIGINT", () => {
  server.close();
  process.exit(0);
});

process.on("SIGTERM", () => {
  server.close((err) => {
    if (err) {
      logger.error({ err }, "Error during server shutdown");
      process.exit(1);
    }
    process.exit(0);
  });
});
