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
  readonly messageEn: string;
  readonly messageAr: string;
}

export interface ErrorResponse {
  readonly errorCode: string;
  readonly errorMessageEn: string;
  readonly errorMessageAr: string;
  readonly traceId: string | null;
}

export const NO_ERROR: AppError = Object.freeze({
  code: "",
  messageEn: "",
  messageAr: "",
});

export function createError(
  code: string,
  messageEn: string,
  messageAr: string
): AppError {
  if (!code.trim() || !messageEn.trim() || !messageAr.trim()) {
    throw new Error(
      "AppError requires non-empty code, messageEn, and messageAr."
    );
  }
  return Object.freeze({
    code: code.trim(),
    messageEn: messageEn.trim(),
    messageAr: messageAr.trim(),
  });
}

export function toErrorResponse(
  error: AppError,
  traceId?: string
): ErrorResponse {
  return {
    errorCode: error.code,
    errorMessageEn: error.messageEn,
    errorMessageAr: error.messageAr,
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
