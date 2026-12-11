import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { env } from "./env.ts";

export function clientIp(c: Context): string {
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
