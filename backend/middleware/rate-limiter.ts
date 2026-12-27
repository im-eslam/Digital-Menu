import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, MiddlewareHandler } from "hono";
import { rateLimiter } from "hono-rate-limiter";
import { handleResult } from "../common/http.ts";
import { GLOBAL_ERRORS } from "../common/types/global-errors.ts";
import { Result } from "../common/returns.ts";
import { env } from "../lib/env.ts";

function hasIncoming(value: unknown): value is { incoming: unknown } {
  return typeof value === "object" && value !== null && "incoming" in value;
}

function clientIp(c: Context): string {
  if (env.trustProxy) {
    const forwarded = c.req
      .header("x-forwarded-for")
      ?.split(",")
      .at(-1)
      ?.trim();
    if (forwarded) {
      return forwarded;
    }
  }
  if (hasIncoming(c.env)) {
    return getConnInfo(c).remote.address ?? "unknown";
  }
  return "unknown";
}

export function rateLimit(options: {
  windowMs: number;
  limit: number;
}): MiddlewareHandler {
  return rateLimiter({
    ...options,
    standardHeaders: "draft-7",
    keyGenerator: clientIp,
    handler: async (c, _next, limiterOptions) =>
      handleResult(
        c,
        Result.fail(
          GLOBAL_ERRORS.TooManyRequests,
          `rate limit hit by ${await limiterOptions.keyGenerator(c)}`
        )
      ),
  });
}
