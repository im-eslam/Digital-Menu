import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { DEFAULT_CLIENT_ID } from "../clients/ids.ts";
import { resolveClientId, type AppVariables } from "./common/controller.ts";
import { GlobalErrors, globalErrorHandler } from "./common/exceptions.ts";
import { logger } from "./common/logger.ts";
import { toErrorResponse } from "./common/results.ts";
import { env } from "./data/db.ts";
import { adminController } from "./features/admin/controller.ts";
import { healthController } from "./features/health/controller.ts";
import { reviewsController } from "./features/reviews/controller.ts";

export const app = new Hono<{ Variables: AppVariables }>();

// 1. Attach TraceId, Security Headers, and Request Timing
app.use("*", secureHeaders(), async (c, next) => {
  const started = performance.now();
  const traceId = randomUUID();
  c.set("traceId", traceId);
  c.header("X-Trace-Id", traceId);
  c.set("clientId", DEFAULT_CLIENT_ID);

  await next();

  if (c.req.path !== "/api/health" || c.res.status >= 400) {
    logger.info(`${c.req.method} ${c.req.path} -> ${c.res.status}`, {
      clientId: c.get("clientId"),
      ms: Math.round(performance.now() - started),
    });
  }
});

// 2. CORS + ClientId Resolution + 16 KB Payload Limit on /api/*
app.use(
  "/api/*",
  cors({
    origin: (origin) => (env.corsOrigins.includes(origin) ? origin : null),
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "X-Client-Id"],
  }),
  async (c, next) => {
    const clientId = resolveClientId(c);
    if (!clientId && c.req.path !== "/api/health") {
      return c.json(
        toErrorResponse(GlobalErrors.ClientNotFound, c.get("traceId")),
        404
      );
    }
    if (clientId) {
      c.set("clientId", clientId);
    }
    await next();
  },
  bodyLimit({
    maxSize: 16 * 1024,
    onError: (c) =>
      c.json(
        toErrorResponse(GlobalErrors.PayloadTooLarge, c.get("traceId")),
        413
      ),
  })
);

// 3. Feature Controllers
app.route("/api", healthController);
app.route("/api", adminController);
app.route("/api", reviewsController);

// 4. Fallback 404 & Global Exception Handler
app.notFound((c) =>
  c.json(toErrorResponse(GlobalErrors.NotFound, c.get("traceId")), 404)
);
app.onError(globalErrorHandler);
