import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { logger } from "../util/logger.ts";
import { GlobalErrors, type AppErrorType } from "./error.ts";
import type { AppError, Result } from "./results.ts";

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

const HTTP_STATUS_TO_ERROR: Partial<Record<number, AppError>> = {
  400: GlobalErrors.Validation,
  401: GlobalErrors.Unauthorized,
  403: GlobalErrors.Forbidden,
  404: GlobalErrors.NotFound,
  413: GlobalErrors.PayloadTooLarge,
};

function logFailure(error: AppError, c: Context, cause?: unknown): void {
  const base = { code: error.code, method: c.req.method, path: c.req.path };
  const logData = cause === undefined ? base : { ...base, err: cause };

  switch (error.type) {
    case "Validation":
    case "NotFound":
    case "TooLarge":
      logger.info(logData, "Request failed");
      break;
    case "Conflict":
    case "Unauthorized":
    case "Forbidden":
      logger.warn(logData, "Request failed");
      break;
    case "Unavailable":
    case "Failure":
      logger.error(logData, "Server error");
      break;
    default: {
      const exhaustive: never = error.type;
      return exhaustive;
    }
  }
}

function respondWithError(c: Context, error: AppError): Response {
  return c.json(
    { type: error.type, code: error.code },
    ERROR_HTTP_STATUS[error.type]
  );
}

export function handleResult<T>(c: Context, result: Result<T>): Response {
  if (!result.isSuccess) {
    logFailure(result.error, c);
    return respondWithError(c, result.error);
  }

  if (result.value === undefined) {
    return c.body(null, 204);
  }

  return c.json(result.value, 200);
}

export function handleException(c: Context, error: unknown): Response {
  if (error instanceof HTTPException) {
    const appError =
      HTTP_STATUS_TO_ERROR[error.status] ?? GlobalErrors.HttpError;
    logFailure(appError, c, error.status >= 500 ? error : undefined);
    return respondWithError(c, appError);
  }

  logFailure(GlobalErrors.InternalServerError, c, error);
  return respondWithError(c, GlobalErrors.InternalServerError);
}
