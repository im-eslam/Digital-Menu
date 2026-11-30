export type FailureErrorType =
  | "Validation"
  | "NotFound"
  | "Conflict"
  | "Unauthorized"
  | "Forbidden"
  | "Unavailable"
  | "Failure";

export type ErrorType = "None" | FailureErrorType;

export interface AppError {
  readonly code: string;
  readonly detail: string;
}

export interface ErrorResponse {
  readonly errorCode: string;
  readonly traceId: string | null;
}

export const NO_ERROR: AppError = Object.freeze({
  code: "",
  detail: "",
});

export function createError(code: string, detail: string): AppError {
  if (!code.trim() || !detail.trim()) {
    throw new Error("AppError requires non-empty code and detail.");
  }
  return Object.freeze({
    code: code.trim(),
    detail: detail.trim(),
  });
}

export function toErrorResponse(
  error: AppError,
  traceId?: string
): ErrorResponse {
  return {
    errorCode: error.code,
    traceId: traceId?.trim() ? traceId.trim() : null,
  };
}

export type Result<T = void> =
  | {
      readonly isSuccess: true;
      readonly isFailure: false;
      readonly errorType: "None";
      readonly error: AppError;
      readonly value: T;
    }
  | {
      readonly isSuccess: false;
      readonly isFailure: true;
      readonly errorType: FailureErrorType;
      readonly error: AppError;
      readonly value: undefined;
    };

export const Result = {
  ok<T = void>(value?: T): Result<T> {
    return {
      isSuccess: true,
      isFailure: false,
      errorType: "None",
      error: NO_ERROR,
      value: value as T,
    };
  },

  fail<T = never>(errorType: FailureErrorType, error: AppError): Result<T> {
    if (!error.code) {
      throw new Error("A failed Result requires a valid AppError.");
    }
    return {
      isSuccess: false,
      isFailure: true,
      errorType,
      error,
      value: undefined,
    };
  },
} as const;
