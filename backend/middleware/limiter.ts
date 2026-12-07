import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { rateLimiter } from "hono-rate-limiter";
import { env } from "../util/env.ts";
import { handleResult } from "../common/controller.ts";
import { GLOBAL_ERRORS } from "../common/errors.ts";
import { fail } from "../common/results.ts";

function clientIp(c: Context): string {
  if (env.trustProxy) {
    const forwarded = c.req
      .header("x-forwarded-for")
      ?.split(",")
      .at(-1)
      ?.trim();
    if (forwarded) return forwarded;
  }
  const envBindings = c.env as { incoming?: unknown } | undefined;
  if (envBindings?.incoming) {
    return getConnInfo(c).remote.address ?? "unknown";
  }
  return "unknown";
}

export function rateLimit(options: { windowMs: number; limit: number }) {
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
