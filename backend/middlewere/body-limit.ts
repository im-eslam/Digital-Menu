import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { handleResult } from "../common/controller.ts";
import { GLOBAL_ERRORS } from "../common/errors.ts";
import { fail } from "../common/result.ts";

export function limitBody(maxSize: number): MiddlewareHandler {
  return bodyLimit({
    maxSize,
    onError: (c) => handleResult(c, fail(GLOBAL_ERRORS.PayloadTooLarge)),
  });
}
