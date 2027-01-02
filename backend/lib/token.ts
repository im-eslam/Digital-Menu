import { sign, verify } from "hono/jwt";
import { JwtTokenExpired } from "hono/utils/jwt/types";
import { z } from "zod";
import { Outcome } from "../common/returns.ts";
import { env } from "./env.ts";

const TOKEN_TTL_SECONDS = 2 * 60 * 60;
const PG_INT32_MAX = 2_147_483_647;

const tokenPayloadSchema = z.object({
  userId: z.number().int().min(1).max(PG_INT32_MAX),
  clientId: z.string().min(1).nullable(),
  iat: z.number().int(),
  exp: z.number().int(),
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

export type TokenPayload = Pick<
  z.infer<typeof tokenPayloadSchema>,
  "userId" | "clientId"
>;
export type TokenFailureReason = "missing_token" | "expired" | "invalid";

export async function authenticateToken(
  authorizationHeader: string | undefined
): Promise<Outcome<TokenPayload, TokenFailureReason>> {
  const token = extractBearerToken(authorizationHeader);
  if (!token) {
    return Outcome.fail("missing_token", "missing or malformed bearer token");
  }

  let rawPayload: unknown;
  try {
    rawPayload = await verify(token, env.jwtSecret, "HS256");
  } catch (err) {
    if (err instanceof JwtTokenExpired) {
      return Outcome.fail("expired", "jwt token expired");
    }
    const reason = err instanceof Error ? err.name : "unknown";
    return Outcome.fail("invalid", `jwt verification failed (${reason})`);
  }

  const parsed = tokenPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return Outcome.fail("invalid", parsed.error);
  }

  return Outcome.ok({
    userId: parsed.data.userId,
    clientId: parsed.data.clientId,
  });
}

export async function issueToken(
  userId: number,
  clientId: string | null
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      userId,
      clientId,
      iat: now,
      exp: now + TOKEN_TTL_SECONDS,
    },
    env.jwtSecret,
    "HS256"
  );
}
