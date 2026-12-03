import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { handleResult } from "../../common/controller.ts";
import { fail, ok, type Result } from "../../common/results.ts";
import { REVIEW_LIMITS } from "../../data/schema.ts";
import { AdminController, type AdminEnv } from "../admin/controller.ts";
import {
  createReviewInputSchema,
  listReviewsQuerySchema,
  reviewIdSchema,
} from "./dtos/reviews-write-dto.ts";
import { ReviewErrors } from "./errors.ts";
import { ReviewService } from "./service.ts";

/**
 * @module ReviewsController
 * @returns {Response} 404 - { errorCode: "NOT_FOUND" }
 * @returns {Response} 500 - { errorCode: "SERVER_ERROR" }
 */
export class ReviewsController {
  static routes(): Hono<AdminEnv> {
    const router = new Hono<AdminEnv>();
    router.post(
      "/:clientSlug/reviews",
      ReviewsController.limitBody,
      AdminController.resolveClient,
      ReviewsController.create
    );
    router.get(
      "/:clientSlug/admin/reviews",
      AdminController.resolveClient,
      AdminController.requireAdmin,
      ReviewsController.list
    );
    router.delete(
      "/:clientSlug/admin/reviews/:id",
      AdminController.resolveClient,
      AdminController.requireAdmin,
      ReviewsController.remove
    );
    return router;
  }

  private static readonly limitBody = bodyLimit({
    maxSize: REVIEW_LIMITS.payload.maxBytes,
    onError: (c) => handleResult(c, fail(ReviewErrors.PayloadTooLarge)),
  });

  /**
   * @name POST /api/:clientSlug/reviews
   * @returns {Response} 200 - ReviewCreatedResponse
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 413 - { errorCode: "PAYLOAD_TOO_LARGE" }
   */
  static async create(c: Context<AdminEnv>): Promise<Response> {
    const body = await ReviewsController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = createReviewInputSchema.safeParse(body.value);
    if (!parsed.success) {
      return handleResult(c, fail(ReviewErrors.InvalidInput));
    }

    const result = await ReviewService.create(
      c.get("clientSlug"),
      c.get("clientIsActive"),
      parsed.data
    );
    return handleResult(c, result);
  }

  /**
   * @name GET /api/:clientSlug/admin/reviews
   * @returns {Response} 200 - ReviewListResponse
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async list(c: Context<AdminEnv>): Promise<Response> {
    const parsed = listReviewsQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return handleResult(c, fail(ReviewErrors.InvalidInput));
    }

    const result = await ReviewService.list(c.get("clientSlug"), parsed.data);
    return handleResult(c, result);
  }

  /**
   * @name DELETE /api/:clientSlug/admin/reviews/:id
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "REVIEW_NOT_FOUND" }
   */
  static async remove(c: Context<AdminEnv>): Promise<Response> {
    const parsed = reviewIdSchema.safeParse(c.req.param("id"));
    if (!parsed.success) {
      return handleResult(c, fail(ReviewErrors.InvalidInput));
    }

    const result = await ReviewService.remove(c.get("clientSlug"), parsed.data);
    return handleResult(c, result);
  }

  private static async readJsonBody(c: Context): Promise<Result<unknown>> {
    try {
      const body: unknown = await c.req.json();
      return ok(body);
    } catch {
      return fail(ReviewErrors.InvalidInput);
    }
  }
}
