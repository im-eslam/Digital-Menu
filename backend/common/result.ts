export type ErrorCategory =
  | "Validation"
  | "Unauthorized"
  | "Forbidden"
  | "NotFound"
  | "Conflict"
  | "PayloadTooLarge"
  | "TooManyRequests"
  | "InternalServerError";

export interface AppError {
  readonly type: ErrorCategory;
  readonly code: string;
}

export type Result<T = void> =
  | { readonly isSuccess: true; readonly value: T }
  | {
      readonly isSuccess: false;
      readonly error: AppError;
      readonly cause?: unknown;
    };

export function ok(): Result<void>;
export function ok<T>(value: T): Result<T>;
export function ok(value?: unknown): Result<unknown> {
  return { isSuccess: true, value };
}

export function fail<T = never>(error: AppError, cause?: unknown): Result<T> {
  return cause !== undefined
    ? { isSuccess: false, error, cause }
    : { isSuccess: false, error };
}
