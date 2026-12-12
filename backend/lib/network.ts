import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { env } from "./env.ts";

function hasIncoming(value: unknown): value is { incoming: unknown } {
  return typeof value === "object" && value !== null && "incoming" in value;
}

export function clientIp(c: Context): string {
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
