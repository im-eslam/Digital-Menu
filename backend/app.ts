import { Hono } from "hono";
import { except } from "hono/combine";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { handleResult } from "./common/http.ts";
import { GLOBAL_ERRORS } from "./common/types/global-errors.ts";
import { Result } from "./common/returns.ts";
import { env } from "./lib/env.ts";
import { limitBody } from "./middleware/body-limit.ts";
import { AuthController } from "./routes/auth/controller.ts";
import { DatabaseController } from "./routes/database/controller.ts";
import { MenuController } from "./routes/menu/controller.ts";
import { ReviewsController } from "./routes/reviews/controller.ts";
import { UsersController } from "./routes/users/controller.ts";

export const app = new Hono();

app.use("*", requestId());
app.use("*", secureHeaders());

app.use(
  "/api/*",
  cors({
    origin: env.corsOrigins,
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "If-None-Match"],
    exposeHeaders: ["Retry-After", "ETag"],
    maxAge: 600,
  })
);

app.use(
  "/api/*",
  except(
    [
      "/api/:clientPath/admin/menu/products/:id/image",
      "/api/:clientPath/admin/menu/popup/image",
    ],
    limitBody(1 * 1024 * 1024)
  )
);

app.use("/api/:clientPath/admin/reviews", compress());
app.use("/api/:clientPath/menu", compress());
app.use("/api/:clientPath/admin/menu/products", compress());

app.route("/api", DatabaseController.routes());
app.route("/api", AuthController.routes());
app.route("/api", UsersController.routes());
app.route("/api", ReviewsController.routes());
app.route("/api", MenuController.routes());

app.notFound((c) => handleResult(c, Result.fail(GLOBAL_ERRORS.NotFound)));
app.onError((error, c) =>
  handleResult(c, Result.fail(GLOBAL_ERRORS.InternalServerError, error))
);
