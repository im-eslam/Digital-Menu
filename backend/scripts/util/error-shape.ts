export class ScriptError extends Error {
  readonly exitCode: number;
  readonly cause?: unknown;

  constructor(message: string, exitCode: number, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.exitCode = exitCode;
    this.cause = cause;
  }
}
