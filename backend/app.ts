import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { except } from "hono/combine";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { rateLimiter } from "hono-rate-limiter";
import { handleResult } from "./common/controller.ts";
import { GLOBAL_ERRORS } from "./common/errors.ts";
import { fail } from "./common/result.ts";
import { AdminController } from "./features/admin/controller.ts";
import { HealthController } from "./features/health/controller.ts";
import { MenuController } from "./features/menu/controller.ts";
import { ReviewsController } from "./features/reviews/controller.ts";
import { env } from "./lib/env.ts";
import { clientIp } from "./lib/network.ts";

function rateLimit(options: {
  windowMs: number;
  limit: number;
}): MiddlewareHandler {
  return rateLimiter({
    ...options,
    standardHeaders: "draft-7",
    keyGenerator: clientIp,
    handler: (c) =>
      handleResult(
        c,
        fail(GLOBAL_ERRORS.TooManyRequests, `rate limit hit by ${clientIp(c)}`)
      ),
  });
}

export const app = new Hono();

app.use("*", requestId());
app.use("*", secureHeaders());

app.use(
  "/api/*",
  cors({
    origin: env.corsOrigins,
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    exposeHeaders: ["Retry-After"],
    maxAge: 600,
  })
);

app.use(
  "/api/*",
  except(
    [
      "/api/:clientId/admin/menu/config/image",
      "/api/:clientId/admin/menu/products/:id/image",
    ],
    bodyLimit({
      maxSize: 1 * 1024 * 1024,
      onError: (c) => handleResult(c, fail(GLOBAL_ERRORS.PayloadTooLarge)),
    })
  )
);

app.use("/api/:clientId/menu", compress());
app.use("/api/:clientPath/admin/reviews", compress());

app.route("/api", HealthController.routes());
app.route(
  "/api",
  AdminController.routes(rateLimit({ windowMs: 15 * 60 * 1000, limit: 10 }))
);
app.route(
  "/api",
  ReviewsController.routes(rateLimit({ windowMs: 10 * 60 * 1000, limit: 10 }))
);
app.route("/api", MenuController.routes());

app.notFound((c) => handleResult(c, fail(GLOBAL_ERRORS.NotFound)));
app.onError((error, c) =>
  handleResult(c, fail(GLOBAL_ERRORS.InternalServerError, error))
);
