import { Hono, type Context } from "hono";
import { z } from "zod";
import { handleResult } from "../../common/controller.ts";
import { fail, ok, type Result } from "../../common/results.ts";
import { Validation } from "../../common/validation.ts";
import { AdminController, type AdminEnv } from "../admin/controller.ts";
import {
  createReviewInputSchema,
  deleteReviewsInputSchema,
  listReviewsQuerySchema,
} from "./dtos/review-write-dto.ts";
import { REVIEW_FIELD_ERROR_MAP, ReviewErrors } from "./errors.ts";
import { ReviewService } from "./service.ts";

/**
 * @module ReviewsController
 * @returns {Response} 404 - { errorCode: "NOT_FOUND" }
 * @returns {Response} 500 - { errorCode: "SERVER_ERROR" }
 */
export class ReviewsController {
  static routes(): Hono<AdminEnv> {
    const router = new Hono<AdminEnv>();
    router.post("/:clientSlug/review", ReviewsController.create);
    router.get(
      "/:clientSlug/admin/reviews",
      AdminController.requireAdmin,
      ReviewsController.list
    );
    router.get(
      "/:clientSlug/admin/reviews/:id",
      AdminController.requireAdmin,
      ReviewsController.getById
    );
    router.post(
      "/:clientSlug/admin/reviews/delete",
      AdminController.requireAdmin,
      ReviewsController.deleteByIds
    );
    router.post(
      "/:clientSlug/admin/reviews/delete-all",
      AdminController.requireAdmin,
      ReviewsController.deleteAll
    );
    return router;
  }

  /**
   * @name POST /api/:clientSlug/review
   * @returns {Response} 204 - No Content
   * @returns {Response} 400 - { errorCode: "MESSAGE_REQUIRED" | "MESSAGE_TOO_SHORT" | "MESSAGE_TOO_LONG" | "NAME_TOO_LONG" | "CONTACT_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
   */
  static async create(c: Context<AdminEnv>): Promise<Response> {
    const body = await ReviewsController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      createReviewInputSchema,
      body.value,
      REVIEW_FIELD_ERROR_MAP,
      ReviewErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const { website, ...input } = parsed.value;
    if (website) {
      return handleResult(c, ok());
    }

    const clientSlug = c.req.param("clientSlug") ?? "";
    const result = await ReviewService.create(clientSlug, input);
    return handleResult(c, result);
  }

  /**
   * @name GET /api/:clientSlug/admin/reviews
   * @returns {Response} 200 - ReviewPageDto
   * @returns {Response} 400 - { errorCode: "SEARCH_TOO_LONG" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async list(c: Context<AdminEnv>): Promise<Response> {
    const parsed = Validation.parse(
      listReviewsQuerySchema,
      c.req.query(),
      REVIEW_FIELD_ERROR_MAP,
      ReviewErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const clientSlug = c.req.param("clientSlug") ?? "";
    const result = await ReviewService.list(clientSlug, parsed.value);
    return handleResult(c, result);
  }

  /**
   * @name GET /api/:clientSlug/admin/reviews/:id
   * @returns {Response} 200 - ReviewDto
   * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   * @returns {Response} 404 - { errorCode: "REVIEW_NOT_FOUND" }
   */
  static async getById(c: Context<AdminEnv>): Promise<Response> {
    const parsed = Validation.parse(
      z.object({ id: z.coerce.number().int().min(1).max(2_147_483_647) }),
      { id: c.req.param("id") },
      REVIEW_FIELD_ERROR_MAP,
      ReviewErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const clientSlug = c.req.param("clientSlug") ?? "";
    const result = await ReviewService.findById(clientSlug, parsed.value.id);
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientSlug/admin/reviews/delete
   * @returns {Response} 200 - { deleted: number }
   * @returns {Response} 400 - { errorCode: "NO_IDS_PROVIDED" | "TOO_MANY_IDS" | "INVALID_INPUT" }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async deleteByIds(c: Context<AdminEnv>): Promise<Response> {
    const body = await ReviewsController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = Validation.parse(
      deleteReviewsInputSchema,
      body.value,
      REVIEW_FIELD_ERROR_MAP,
      ReviewErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const clientSlug = c.req.param("clientSlug") ?? "";
    const result = await ReviewService.deleteByIds(
      clientSlug,
      parsed.value.ids
    );
    return handleResult(c, result);
  }

  /**
   * @name POST /api/:clientSlug/admin/reviews/delete-all
   * @returns {Response} 200 - { deleted: number }
   * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
   * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
   */
  static async deleteAll(c: Context<AdminEnv>): Promise<Response> {
    const clientSlug = c.req.param("clientSlug") ?? "";
    const result = await ReviewService.deleteAll(clientSlug);
    return handleResult(c, result);
  }

  private static async readJsonBody(c: Context): Promise<Result<unknown>> {
    try {
      const body: unknown = await c.req.json();
      return ok(body);
    } catch (err) {
      return fail(ReviewErrors.InvalidInput, err);
    }
  }
}
