import type { Context } from "hono";
import pg from "pg";
import type { AppVariables } from "./controller.ts";
import { logger } from "./logger.ts";
import { createError, toErrorResponse } from "./results.ts";

export const GlobalErrors = {
  DatabaseError: createError("DB_ERROR", "Database operation failed."),
  InternalServerError: createError(
    "SERVER_ERROR",
    "Unexpected internal error."
  ),
  NotFound: createError("NOT_FOUND", "Endpoint not found."),
  ClientNotFound: createError("CLIENT_NOT_FOUND", "Unknown client ID."),
  PayloadTooLarge: createError("PAYLOAD_TOO_LARGE", "Request body too large."),
} as const;

function isDatabaseError(error: unknown): boolean {
  if (error instanceof pg.DatabaseError) return true;
  if (typeof error === "object" && error !== null && "cause" in error) {
    return error.cause instanceof pg.DatabaseError;
  }
  return false;
}

export function globalErrorHandler(
  error: Error,
  c: Context<{ Variables: AppVariables }>
): Response {
  const traceId = c.get("traceId");
  const path = c.req.path;

  if (isDatabaseError(error)) {
    logger.warn("Database error occurred", {
      path,
      traceId,
      message: error.message,
    });
    return c.json(toErrorResponse(GlobalErrors.DatabaseError, traceId), 500);
  }

  logger.error("System crash", {
    path,
    traceId,
    message: error.message,
  });
  return c.json(
    toErrorResponse(GlobalErrors.InternalServerError, traceId),
    500
  );
}
