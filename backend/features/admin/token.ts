import { sign, verify } from "hono/jwt";
import { JwtTokenExpired } from "hono/utils/jwt/types";
import { z } from "zod";
import { env } from "../../lib/env.ts";
import { CLIENT_LIMITS } from "../../schema/_index.ts";

const TOKEN_TTL_SECONDS = 2 * 60 * 60;

const tokenPayloadSchema = z.object({
  adminId: z.number().int().min(1),
  clientId: z.string().max(CLIENT_LIMITS.id.max).nullable(),
});

function extractBearerToken(
  authorizationHeader: string | undefined
): string | null {
  const parts = authorizationHeader?.trim().split(/\s+/);
  if (parts?.length !== 2 || parts[0].toLowerCase() !== "bearer") {
    return null;
  }
  return parts[1];
}

export type TokenOutcome =
  | {
      readonly ok: true;
      readonly adminId: number;
      readonly clientId: string | null;
    }
  | {
      readonly ok: false;
      readonly reason: "missing_token" | "expired" | "invalid";
      readonly cause?: unknown;
    };

export async function issueToken(
  adminId: number,
  clientId: string | null
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      adminId,
      clientId,
      exp: now + TOKEN_TTL_SECONDS,
    },
    env.jwtSecret,
    "HS256"
  );
}

export async function authenticateToken(
  authorizationHeader: string | undefined,
  requestedClientId: string
): Promise<TokenOutcome> {
  const token = extractBearerToken(authorizationHeader);
  if (!token) {
    return {
      ok: false,
      reason: "missing_token",
      cause: "missing or malformed bearer token",
    };
  }

  let rawPayload: unknown;
  try {
    rawPayload = await verify(token, env.jwtSecret, "HS256");
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof JwtTokenExpired ? "expired" : "invalid",
      cause: err,
    };
  }

  const parsed = tokenPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return { ok: false, reason: "invalid", cause: parsed.error };
  }

  if (
    parsed.data.clientId !== null &&
    parsed.data.clientId !== requestedClientId
  ) {
    return {
      ok: false,
      reason: "invalid",
      cause: `scope mismatch: token clientId=${parsed.data.clientId} requested=${requestedClientId}`,
    };
  }

  return {
    ok: true,
    adminId: parsed.data.adminId,
    clientId: parsed.data.clientId,
  };
}
