import type { ErrorCategory } from "./types/error-category.ts";

export interface AppError {
  readonly type: ErrorCategory;
  readonly code: string;
}

export type Result<Value> = Success<Value> | Failure<AppError>;
export type Outcome<Value, Reason> = Success<Value> | Failure<Reason>;

type Success<Value> = { readonly isSuccess: true; readonly value: Value };
type Failure<Reason> = {
  readonly isSuccess: false;
  readonly error: Reason;
  readonly cause?: unknown;
};

function ok<Value>(value?: Value): Success<Value> {
  return { isSuccess: true, value } as Success<Value>;
}
function fail<Reason>(error: Reason, cause?: unknown): Failure<Reason> {
  return cause !== undefined
    ? { isSuccess: false, error, cause }
    : { isSuccess: false, error };
}

function resultOk(): Result<void>;
function resultOk<Value>(value: Value): Result<Value>;
function resultOk<Value>(value?: Value): Result<Value> {
  return ok(value);
}
function resultFail(error: AppError, cause?: unknown): Result<never> {
  return fail(error, cause);
}

function outcomeOk<Reason>(): Outcome<void, Reason>;
function outcomeOk<Value, Reason>(value: Value): Outcome<Value, Reason>;
function outcomeOk<Value, Reason>(value?: Value): Outcome<Value, Reason> {
  return ok(value);
}
function outcomeFail<Reason>(
  error: Reason,
  cause?: unknown
): Outcome<never, Reason> {
  return fail(error, cause);
}

export const Result = {
  ok: resultOk,
  fail: resultFail,
} as const;

export const Outcome = {
  ok: outcomeOk,
  fail: outcomeFail,
} as const;
