import { Hono, type Context, type Env } from "hono";
import { handleResult, readJsonBody } from "../../common/http.ts";
import { Result } from "../../common/returns.ts";
import { parseInput } from "../../common/validation.ts";
import { rateLimit } from "../../middlewere/rate-limiter.ts";
import { USER_PERMISSIONS } from "../../models/users.ts";
import { UsersController } from "../users/controller.ts";
import {
  createReviewInputSchema,
  deleteReviewsInputSchema,
  listReviewsQuerySchema,
  reviewIdParamSchema,
} from "./dtos/review-write-dto.ts";
import { REVIEW_FIELD_ERROR_MAP, ReviewFieldErrors } from "./errors.ts";
import { ReviewService } from "./service.ts";

type ClientContext = Context<Env, "/:clientPath/*">;
type ReviewContext = Context<Env, "/:clientPath/admin/reviews/:id">;

export class ReviewsController {
  static routes(): Hono {
    const router = new Hono();
    router.post(
      "/:clientPath/review",
      rateLimit({ windowMs: 10 * 60 * 1000, limit: 10 }),
      ReviewsController.create
    );
    router.get(
      "/:clientPath/admin/reviews",
      UsersController.requireAuth,
      UsersController.requirePermission(USER_PERMISSIONS.reviews),
      ReviewsController.list
    );
    router.get(
      "/:clientPath/admin/reviews/:id",
      UsersController.requireAuth,
      UsersController.requirePermission(USER_PERMISSIONS.reviews),
      ReviewsController.getById
    );
    router.post(
      "/:clientPath/admin/reviews/delete",
      UsersController.requireAuth,
      UsersController.requirePermission(USER_PERMISSIONS.reviews),
      ReviewsController.deleteByIds
    );
    router.post(
      "/:clientPath/admin/reviews/delete-all",
      UsersController.requireAuth,
      UsersController.requirePermission(USER_PERMISSIONS.reviews),
      ReviewsController.deleteAll
    );
    return router;
  }

  /**
   * @name POST /api/:clientPath/review
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "MESSAGE_REQUIRED" | "MESSAGE_TOO_SHORT" | "MESSAGE_TOO_LONG" | "NAME_TOO_LONG" | "CONTACT_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   * @returns {Response} 429 - { errorCode: "GLOBAL_TOO_MANY_REQUESTS" }
   */
  static async create(c: ClientContext): Promise<Response> {
    const body = await readJsonBody(c, ReviewFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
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
      return handleResult(c, Result.ok());
    }

    const result = await ReviewService.create(c.req.param("clientPath"), input);
    return handleResult(c, result);
  }

  /**
   * @name GET /api/:clientPath/admin/reviews
   * @returns {Response} 200 - ReviewPageDto
   * @returns {Response} 400 - { errorCode: "SEARCH_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   */
  static async list(c: ClientContext): Promise<Response> {
    const parsed = parseInput(
      listReviewsQuerySchema,
      c.req.query(),
      REVIEW_FIELD_ERROR_MAP,
      ReviewFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await ReviewService.list(
      c.req.param("clientPath"),
      parsed.value
    );
    return handleResult(c, result);
  }

  /**
   * @name GET /api/:clientPath/admin/reviews/:id
   * @returns {Response} 200 - ReviewDto
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "REVIEW_NOT_FOUND" }
   */
  static async getById(c: ReviewContext): Promise<Response> {
    const parsed = parseInput(
      reviewIdParamSchema,
      { id: c.req.param("id") },
      REVIEW_FIELD_ERROR_MAP,
      ReviewFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await ReviewService.getById(
      c.req.param("clientPath"),
      parsed.value.id
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientPath/admin/reviews/delete
   * @returns {Response} 200 - { deleted: number }
   * @returns {Response} 400 - { errorCode: "NO_IDS_PROVIDED" | "TOO_MANY_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   */
  static async deleteByIds(c: ClientContext): Promise<Response> {
    const body = await readJsonBody(c, ReviewFieldErrors.InvalidInput);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = parseInput(
      deleteReviewsInputSchema,
      body.value,
      REVIEW_FIELD_ERROR_MAP,
      ReviewFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await ReviewService.deleteByIds(
      c.req.param("clientPath"),
      parsed.value.ids
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientPath/admin/reviews/delete-all
   * @returns {Response} 200 - { deleted: number }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   */
  static async deleteAll(c: ClientContext): Promise<Response> {
    const result = await ReviewService.deleteAll(c.req.param("clientPath"));
    return handleResult(c, result);
  }
}
