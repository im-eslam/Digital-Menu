import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { handleResult } from "../common/http.ts";
import { Result } from "../common/returns.ts";
import { GLOBAL_ERRORS } from "../common/types/global-errors.ts";

const BODY_LIMIT_HANDLERS = new WeakSet<object>();

export function limitBody(maxSize: number): MiddlewareHandler {
  const enforce = bodyLimit({
    maxSize,
    onError: (c) => handleResult(c, Result.fail(GLOBAL_ERRORS.PayloadTooLarge)),
  });

  const handler: MiddlewareHandler = (c, next) => {
    const routes = c.req.matchedRoutes;
    const selfIndex = routes.findIndex((route) => route.handler === handler);
    const hasRouteOverride =
      selfIndex !== -1 &&
      routes
        .slice(selfIndex + 1)
        .some((route) => BODY_LIMIT_HANDLERS.has(route.handler));

    return hasRouteOverride ? next() : enforce(c, next);
  };

  BODY_LIMIT_HANDLERS.add(handler);
  return handler;
}
