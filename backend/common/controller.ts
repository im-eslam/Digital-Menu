import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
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
  clientId: string;
};

export const ValidationErrors = {
  default: createError(
    "VALIDATION_ERROR",
    "Data validation failed. Review the data submitted.",
    "فشل التحقق من صحة البيانات المدخلة. يرجى مراجعة المدخلات."
  ),
  custom: (messageEn: string, messageAr: string): AppError =>
    createError("VALIDATION_ERROR", messageEn, messageAr),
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
  const summary = `[${error.code}]: ${error.messageEn} | Path: ${path}`;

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

export function handleResult<T>(
  c: Context,
  result: Result<T>,
  successStatus: ContentfulStatusCode = 200
): Response {
  if (result.isFailure) {
    logFailure(result.errorType, result.error, c.req.path);
    const traceId = (c.get as (key: string) => unknown)("traceId");
    const payload = toErrorResponse(
      result.error,
      typeof traceId === "string" ? traceId : undefined
    );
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

export function resolveClientId(c: Context): string {
  const header = c.req.header("x-client-id")?.trim().toLowerCase();
  if (header && /^[a-z0-9_-]{1,50}$/.test(header)) {
    return header;
  }

  const host = (c.req.header("host") ?? "").split(":")[0].toLowerCase();
  if (host && host !== "localhost" && host !== "127.0.0.1") {
    const parts = host.split(".");
    if (parts.length === 2 && parts[1] === "localhost" && parts[0]) {
      return parts[0];
    }
    if (parts.length >= 3 && parts[0] && parts[0] !== "www") {
      return parts[0];
    }
  }

  return "898";
}
