import { Hono, type Context, type Env } from "hono";
import { handleResult } from "../../common/controller.ts";
import { rateLimit } from "../../middleware/limiter.ts";
import { fail, ok, type Result } from "../../common/results.ts";
import { Validation } from "../../common/validation.ts";
import { AdminController } from "../admin/controller.ts";
import {
  createReviewInputSchema,
  deleteReviewsInputSchema,
  listReviewsQuerySchema,
  reviewIdParamSchema,
} from "./dtos/review-write-dto.ts";
import { REVIEW_FIELD_ERROR_MAP, ReviewFieldErrors } from "./errors.ts";
import { ReviewService } from "./service.ts";

type ClientContext = Context<Env, "/:clientId/*">;
type ReviewContext = Context<Env, "/:clientId/admin/reviews/:id">;

const SUBMIT_RATE_LIMIT = { windowMs: 10 * 60 * 1000, limit: 10 };

/**
 * @module ReviewsController
 * @returns {Response} 404 - { errorCode: "GLOBAL_NOT_FOUND" }
 * @returns {Response} 413 - { errorCode: "GLOBAL_PAYLOAD_TOO_LARGE" }
 * @returns {Response} 500 - { errorCode: "GLOBAL_SERVER_ERROR" }
 */
export class ReviewsController {
  static routes(): Hono {
    const router = new Hono();
    router.post(
      "/:clientId/review",
      rateLimit(SUBMIT_RATE_LIMIT),
      ReviewsController.create
    );
    router.get(
      "/:clientId/admin/reviews",
      AdminController.requireAdmin,
      ReviewsController.list
    );
    router.get(
      "/:clientId/admin/reviews/:id",
      AdminController.requireAdmin,
      ReviewsController.getById
    );
    router.post(
      "/:clientId/admin/reviews/delete",
      AdminController.requireAdmin,
      ReviewsController.deleteByIds
    );
    router.post(
      "/:clientId/admin/reviews/delete-all",
      AdminController.requireAdmin,
      ReviewsController.deleteAll
    );
    return router;
  }

  /**
   * @name POST /api/:clientId/review
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "MESSAGE_REQUIRED" | "MESSAGE_TOO_SHORT" | "MESSAGE_TOO_LONG" | "NAME_TOO_LONG" | "CONTACT_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   * @returns {Response} 429 - { errorCode: "GLOBAL_TOO_MANY_REQUESTS" }
   */
  static async create(c: ClientContext): Promise<Response> {
    const body = await ReviewsController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      createReviewInputSchema,
      body.value,
      REVIEW_FIELD_ERROR_MAP,
      ReviewFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const { website, ...input } = parsed.value;
    if (website) {
      return handleResult(c, ok());
    }

    const result = await ReviewService.create(c.req.param("clientId"), input);
    return handleResult(c, result);
  }

  /**
   * @name GET /api/:clientId/admin/reviews
   * @returns {Response} 200 - ReviewPageDto
   * @returns {Response} 400 - { errorCode: "SEARCH_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async list(c: ClientContext): Promise<Response> {
    const parsed = Validation.parse(
      listReviewsQuerySchema,
      c.req.query(),
      REVIEW_FIELD_ERROR_MAP,
      ReviewFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await ReviewService.list(
      c.req.param("clientId"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name GET /api/:clientId/admin/reviews/:id
   * @returns {Response} 200 - ReviewDto
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "REVIEW_NOT_FOUND" } (also when the review belongs to another client)
   */
  static async getById(c: ReviewContext): Promise<Response> {
    const parsed = Validation.parse(
      reviewIdParamSchema,
      { id: c.req.param("id") },
      REVIEW_FIELD_ERROR_MAP,
      ReviewFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await ReviewService.getById(
      c.req.param("clientId"),
      parsed.value.id
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/reviews/delete
   * @returns {Response} 200 - { deleted: number }
   * @returns {Response} 400 - { errorCode: "NO_IDS_PROVIDED" | "TOO_MANY_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async deleteByIds(c: ClientContext): Promise<Response> {
    const body = await ReviewsController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      deleteReviewsInputSchema,
      body.value,
      REVIEW_FIELD_ERROR_MAP,
      ReviewFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await ReviewService.deleteByIds(
      c.req.param("clientId"),
      parsed.value.ids
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientId/admin/reviews/delete-all
   * @returns {Response} 200 - { deleted: number }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async deleteAll(c: ClientContext): Promise<Response> {
    const result = await ReviewService.deleteAll(c.req.param("clientId"));
    return handleResult(c, result);
  }

  private static async readJsonBody(c: Context): Promise<Result<unknown>> {
    try {
      const body: unknown = await c.req.json();
      return ok(body);
    } catch (err) {
      return fail(ReviewFieldErrors.InvalidInput, err);
    }
  }
}
