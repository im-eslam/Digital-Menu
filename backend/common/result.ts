import type { ErrorCategory } from "./types/error-category.ts";

type Success<T> = {
  readonly isSuccess: true;
  readonly T: T;
};

type Failure<E> = {
  readonly isSuccess: false;
  readonly error: E;
  readonly cause?: unknown;
};

function makeSuccess<T>(T: T): Success<T> {
  return { isSuccess: true, T };
}

function makeFailure<E>(error: E, cause?: unknown): Failure<E> {
  return cause !== undefined
    ? { isSuccess: false, error, cause }
    : { isSuccess: false, error };
}

function resultOk(): Result<void>;
function resultOk<T>(T: T): Result<T>;
function resultOk(T?: unknown): Result<unknown> {
  return makeSuccess(T);
}

function outcomeOk<E = never>(): Outcome<void, E>;
function outcomeOk<T, E = never>(T: T): Outcome<T, E>;
function outcomeOk(T?: unknown): Outcome<unknown, unknown> {
  return makeSuccess(T);
}

export interface AppError {
  readonly type: ErrorCategory;
  readonly code: string;
}

export type Outcome<T, E> = Success<T> | Failure<E>;
export type Result<T = void> = Outcome<T, AppError>;

export const Result = {
  ok: resultOk,
  fail<T = never>(error: AppError, cause?: unknown): Result<T> {
    return makeFailure(error, cause);
  },
} as const;

export const Outcome = {
  ok: outcomeOk,
  fail<E, T = never>(
    error: E,
    cause?: unknown
  ): Outcome<T, E> {
    return makeFailure(error, cause);
  },
} as const;
