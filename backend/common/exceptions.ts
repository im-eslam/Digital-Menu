import type { Context } from "hono";
import pg from "pg";
import type { AppVariables } from "./controller.ts";
import { logger } from "./logger.ts";
import { createError, toErrorResponse } from "./results.ts";

export const GlobalErrors = {
  DatabaseError: createError(
    "DB_ERROR",
    "A database operation failed. Please check your data and try again.",
    "فشلت عملية قاعدة البيانات. يرجى التحقق من البيانات والمحاولة مرة أخرى."
  ),
  InternalServerError: createError(
    "SERVER_ERROR",
    "An unexpected error occurred.",
    "حدث خطأ غير متوقع في الخادم."
  ),
  NotFound: createError(
    "NOT_FOUND",
    "The requested endpoint was not found.",
    "لم يتم العثور على المسار المطلوب."
  ),
  PayloadTooLarge: createError(
    "PAYLOAD_TOO_LARGE",
    "The submitted data is too large.",
    "حجم البيانات المرسلة كبير جداً."
  ),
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
