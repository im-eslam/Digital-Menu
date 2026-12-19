import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { handleResult } from "../common/http.ts";
import { GLOBAL_ERRORS } from "../common/types/global-errors.ts";
import { Result } from "../common/returns.ts";

export function limitBody(maxSize: number): MiddlewareHandler {
  return bodyLimit({
    maxSize,
    onError: (c) => handleResult(c, Result.fail(GLOBAL_ERRORS.PayloadTooLarge)),
  });
}
