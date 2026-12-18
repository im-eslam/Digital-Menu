import { sign, verify } from "hono/jwt";
import { JwtTokenExpired } from "hono/utils/jwt/types";
import { z } from "zod";
import { Outcome, type Result } from "../common/return.ts";
import { env } from "./env.ts";

const TOKEN_TTL_SECONDS = 2 * 60 * 60;

const tokenPayloadSchema = z.object({
  userId: z.number().int().min(1),
  clientId: z.string().nullable(),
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

export type TokenPayload = z.infer<typeof tokenPayloadSchema>;
export type TokenFailureReason = "missing_token" | "expired" | "invalid";

export async function issueToken(
  userId: number,
  clientId: string | null
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      userId,
      clientId,
      exp: now + TOKEN_TTL_SECONDS,
    },
    env.jwtSecret,
    "HS256"
  );
}

export async function authenticateToken(
  authorizationHeader: string | undefined
): Promise<Result<TokenPayload, TokenFailureReason>> {
  const token = extractBearerToken(authorizationHeader);
  if (!token) {
    return Outcome.fail("missing_token", "missing or malformed bearer token");
  }

  let rawPayload: unknown;
  try {
    rawPayload = await verify(token, env.jwtSecret, "HS256");
  } catch (err) {
    return Outcome.fail(
      err instanceof JwtTokenExpired ? "expired" : "invalid",
      err
    );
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
