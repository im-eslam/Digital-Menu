import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { handleException, handleResult } from "./common/controller.ts";
import { GlobalErrors } from "./common/error.ts";
import { fail } from "./common/results.ts";
// import { adminController } from "./features/admin/controller.ts";
// import { healthController } from "./features/health/controller.ts";
// import { reviewsController } from "./features/reviews/controller.ts";
import { env } from "./util/env.ts";
import { logger } from "./util/logger.ts";

export const app = new Hono();

// app.route("/api", healthController);

app.use("*", secureHeaders(), async (c, next) => {
  const started = performance.now();
  await next();

  logger.info(
    {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms: Math.round(performance.now() - started),
    },
    "Request completed"
  );
});

app.use(
  "/api/*",
  cors({
    origin: (origin) => (env.corsOrigins.includes(origin) ? origin : null),
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type"],
  })
);

// app.route("/api", adminController);
// app.route("/api", reviewsController);

app.notFound((c) => handleResult(c, fail(GlobalErrors.NotFound)));
app.onError((error, c) => handleException(c, error));
