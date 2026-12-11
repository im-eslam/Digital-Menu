export class ScriptError extends Error {
  readonly exitCode: number;

  constructor(message: string, exitCode: number, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.exitCode = exitCode;
  }
}
