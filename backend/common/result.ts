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

// Result<T>'s error slot is always AppError - HTTP-mapped, for anything
// that has a Context. Unchanged from before this whole detour started.
export type Result<T = void> =
  | { readonly isSuccess: true; readonly value: T }
  | {
      readonly isSuccess: false;
      readonly error: AppError;
      readonly cause?: unknown;
    };

// A second, separate type for code with no Context - lib/ functions that
// must report a typed failure without deciding HTTP status. E is whatever
// that file wants: a string union, an enum, anything.
export type Outcome<T, E> =
  | { readonly isSuccess: true; readonly value: T }
  | { readonly isSuccess: false; readonly error: E; readonly cause?: unknown };

export function ok<T>(value: T): Result<T>;
export function ok<T>(value: T): Outcome<T, never>;
export function ok(value: unknown) {
  return { isSuccess: true, value };
}

export function fail<T = never>(error: AppError, cause?: unknown): Result<T>;
export function fail<T = never, E = AppError>(
  error: E,
  cause?: unknown
): Outcome<T, E>;
export function fail(error: unknown, cause?: unknown) {
  return cause !== undefined
    ? { isSuccess: false, error, cause }
    : { isSuccess: false, error };
}
