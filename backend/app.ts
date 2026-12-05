import { Hono } from "hono";
import { cors } from "hono/cors";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { handleException, handleResult } from "./common/controller.ts";
import { GLOBAL_ERRORS } from "./common/error.ts";
import { fail } from "./common/results.ts";
import { AdminController } from "./features/admin/controller.ts";
import { HealthController } from "./features/health/controller.ts";
import { MenuController } from "./features/menu/controller.ts";
import { ReviewsController } from "./features/reviews/controller.ts";
import { env } from "./util/env.ts";

export const app = new Hono();

app.use("*", requestId());
app.use("*", secureHeaders());

app.use(
  "/api/*",
  cors({
    origin: (origin) => (env.corsOrigins.includes(origin) ? origin : null),
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  })
);

app.route("/api", HealthController.routes());
app.route("/api", AdminController.routes());
app.route("/api", ReviewsController.routes());
app.route("/api", MenuController.routes());

app.notFound((c) => handleResult(c, fail(GLOBAL_ERRORS.NotFound)));
app.onError((error, c) => handleException(c, error));
