import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  DEFAULT_CLIENT_ID,
  extractSubdomain,
  isClientId,
  type ClientId,
} from "../../clients/ids.ts";
import { logger } from "./logger.ts";
import {
  createError,
  Result,
  toErrorResponse,
  type AppError,
  type FailureErrorType,
} from "./results.ts";

export type AppVariables = {
  traceId: string;
  clientId: ClientId;
};

export const ValidationErrors = {
  default: createError("VALIDATION_ERROR", "Invalid JSON payload."),
} as const;

const ERROR_HTTP_STATUS: Record<FailureErrorType, ContentfulStatusCode> = {
  Validation: 400,
  Unauthorized: 401,
  Forbidden: 403,
  NotFound: 404,
  Conflict: 409,
  Unavailable: 503,
  Failure: 500,
};

function logFailure(
  errorType: FailureErrorType,
  error: AppError,
  path: string
): void {
  const summary = `[${error.code}]: ${error.detail} | Path: ${path}`;

  if (errorType === "Validation" || errorType === "NotFound") {
    logger.info(summary);
    return;
  }
  if (
    errorType === "Conflict" ||
    errorType === "Unauthorized" ||
    errorType === "Forbidden"
  ) {
    logger.warn(summary);
    return;
  }
  logger.error(summary);
}

export function handleResult<T, V extends AppVariables = AppVariables>(
  c: Context<{ Variables: V }>,
  result: Result<T>,
  successStatus: ContentfulStatusCode = 200
): Response {
  if (result.isFailure) {
    logFailure(result.errorType, result.error, c.req.path);
    const payload = toErrorResponse(result.error, c.get("traceId"));
    return c.json(payload, ERROR_HTTP_STATUS[result.errorType]);
  }

  if (result.value === undefined) {
    return c.body(null, 204);
  }

  return c.json(result.value, successStatus);
}

export async function readJson(
  c: Context
): Promise<Result<Record<string, unknown>>> {
  try {
    const raw: unknown = await c.req.json();
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return Result.fail("Validation", ValidationErrors.default);
    }
    return Result.ok(raw as Record<string, unknown>);
  } catch {
    return Result.fail("Validation", ValidationErrors.default);
  }
}

export function resolveClientId(c: Context): ClientId | null {
  const header = c.req.header("x-client-id")?.trim().toLowerCase();
  if (header) {
    return isClientId(header) ? header : null;
  }

  const subdomain = extractSubdomain(c.req.header("host") ?? "");
  if (subdomain) {
    return isClientId(subdomain) ? subdomain : null;
  }

  return DEFAULT_CLIENT_ID;
}
