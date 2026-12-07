import type { Context, Env } from "hono";
import { bodyLimit } from "hono/body-limit";
import { handleResult } from "../../../common/controller.ts";
import { GLOBAL_ERRORS } from "../../../common/errors.ts";
import { fail, ok, type Result } from "../../../common/results.ts";
import { MAX_IMAGE_UPLOAD_BYTES } from "../dtos/menu-write-dto.ts";
import { MenuFieldErrors } from "../errors.ts";

export type ClientContext = Context<Env, "/:clientId/*">;

export const IMAGE_BODY_LIMIT = bodyLimit({
  maxSize: MAX_IMAGE_UPLOAD_BYTES,
  onError: (c) => handleResult(c, fail(GLOBAL_ERRORS.PayloadTooLarge)),
});

export async function readJsonBody(c: Context): Promise<Result<unknown>> {
  try {
    const body: unknown = await c.req.json();
    return ok(body);
  } catch (err) {
    return fail(MenuFieldErrors.InvalidInput, err);
  }
}

export async function readImageField(c: Context): Promise<Result<unknown>> {
  try {
    const form = await c.req.parseBody();
    return ok(form["image"]);
  } catch (err) {
    return fail(MenuFieldErrors.InvalidInput, err);
  }
}
