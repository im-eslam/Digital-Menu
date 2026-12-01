import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { logger } from "../util/logger.ts";
import { GlobalErrors, type AppErrorType } from "./error.ts";
import type { Result } from "./results.ts";

const ERROR_HTTP_STATUS: Record<AppErrorType, ContentfulStatusCode> = {
  Validation: 400,
  Unauthorized: 401,
  Forbidden: 403,
  NotFound: 404,
  Conflict: 409,
  TooLarge: 413,
  Unavailable: 503,
  Failure: 500,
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
  };

  if (statusCode >= 500)
    logger.error({ ...fields, err: cause }, "Server error");
  else logger.warn(fields, "Request rejected");
}

function respondWithError(
  c: Context,
  statusCode: ContentfulStatusCode,
  errorCode: string,
  cause?: unknown
): Response {
  logError(c, statusCode, errorCode, cause);
  return c.json({ errorCode }, statusCode);
}

export function handleResult<T>(c: Context, result: Result<T>): Response {
  if (!result.isSuccess) {
    return respondWithError(
      c,
      ERROR_HTTP_STATUS[result.error.type],
      result.error.code
    );
  }

  if (result.value === undefined) {
    return c.body(null, 204);
  }

  return c.json(result.value, 200);
}

export function handleException(c: Context, error: unknown): Response {
  if (error instanceof HTTPException) {
    return respondWithError(
      c,
      error.status,
      GlobalErrors.HttpError.code,
      error
    );
  }

  return respondWithError(
    c,
    ERROR_HTTP_STATUS.Failure,
    GlobalErrors.InternalServerError.code,
    error
  );
}
