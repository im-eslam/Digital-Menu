import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { logger } from "../lib/logger.ts";
import { Result, type AppError } from "./returns.ts";
import type { ErrorCategory } from "./types/error-category.ts";

const HTTP_ERROR_STATUS: Record<ErrorCategory, ContentfulStatusCode> = {
  Validation: 400,
  Unauthorized: 401,
  Forbidden: 403,
  Conflict: 409,
  NotFound: 404,
  PayloadTooLarge: 413,
  TooManyRequests: 429,
  InternalServerError: 500,
};

function logError(
  c: Context,
  statusCode: ContentfulStatusCode,
  errorCode: string,
  cause?: unknown
): void {
  const fields = {
    errorCode,
    statusCode,
    method: c.req.method,
    path: c.req.path,
    requestId: c.get("requestId"),
  };

  if (statusCode >= 500) {
    logger.error({ ...fields, err: cause }, "Server error");
  } else {
    const err = cause instanceof Error ? cause : undefined;
    logger.warn({ ...fields, err }, "Request rejected");
  }
}

export function handleResult<T>(c: Context, result: Result<T>): Response {
  if (!result.isSuccess) {
    const errorCode = result.error.code;
    const statusCode = HTTP_ERROR_STATUS[result.error.type];

    logError(c, statusCode, errorCode, result.cause);
    return c.json({ errorCode }, statusCode);
  }

  if (result.value === undefined) {
    return c.body(null, 204);
  }

  return c.json(result.value, 200);
}

export async function readJsonBody(
  c: Context,
  invalidInputError: AppError
): Promise<Result<unknown>> {
  try {
    const body: unknown = await c.req.json();
    return Result.ok(body);
  } catch (err) {
    return Result.fail(invalidInputError, err);
  }
}
