import { Hono } from "hono";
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
import { MAX_IMAGE_UPLOAD_BYTES } from "./routes/menu/dtos/write/_helpers.ts";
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

const DEFAULT_BODY_LIMIT = 1 * 1024 * 1024;
const IMAGE_UPLOAD_BODY_LIMIT = MAX_IMAGE_UPLOAD_BYTES + 64 * 1024;
const IMAGE_UPLOAD_PATH =
  /^\/api\/[^/]+\/admin\/menu\/(?:products\/[^/]+\/image|popup\/image)$/;

const defaultBodyLimit = limitBody(DEFAULT_BODY_LIMIT);
const imageUploadBodyLimit = limitBody(IMAGE_UPLOAD_BODY_LIMIT);

app.use("/api/*", (c, next) =>
  c.req.method === "POST" && IMAGE_UPLOAD_PATH.test(c.req.path)
    ? imageUploadBodyLimit(c, next)
    : defaultBodyLimit(c, next)
);

app.use("/api/:clientPath/admin/reviews", compress());
app.use("/api/:clientPath/menu", compress());

app.route("/api", DatabaseController.routes());
app.route("/api", AuthController.routes());
app.route("/api", UsersController.routes());
app.route("/api", ReviewsController.routes());
app.route("/api", MenuController.routes());

app.notFound((c) => handleResult(c, Result.fail(GLOBAL_ERRORS.NotFound)));
app.onError((error, c) =>
  handleResult(c, Result.fail(GLOBAL_ERRORS.InternalServerError, error))
);
