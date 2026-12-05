import type { AppError } from "../../common/results.ts";

export const HealthErrors = {
  DatabaseTimeout: { type: "Unavailable", code: "DATABASE_TIMEOUT" },
} as const satisfies Record<string, AppError>;
