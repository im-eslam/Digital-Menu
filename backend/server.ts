import { serve } from "@hono/node-server";
import { app } from "./app.ts";
import { env } from "./util/env.ts";
import { logger } from "./util/logger.ts";

serve({ fetch: app.fetch, port: env.port }, (info) => {
  logger.info({ port: info.port }, "API listening");
});
