import { createError } from "../../common/results.ts";

export const HealthErrors = {
  Unavailable: createError(
    "SERVICE_UNAVAILABLE",
    "The database is currently unreachable. Please try again shortly.",
    "قاعدة البيانات غير متاحة حالياً. يرجى المحاولة بعد قليل."
  ),
} as const;
