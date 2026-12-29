import { Hono, type Context, type Env } from "hono";
import { handleResult, readJsonBody } from "../../common/http.ts";
import { Result } from "../../common/returns.ts";
import { parseInput } from "../../common/validation.ts";
import { rateLimit } from "../../middleware/rate-limiter.ts";
import { USER_PERMISSIONS } from "../../models/users.ts";
import { AuthController, type AuthContextEnv } from "../auth/controller.ts";
import {
  createReviewInputSchema,
  deleteReviewsInputSchema,
  listReviewsQuerySchema,
  reviewIdParamSchema,
} from "./dtos/review-write-dto.ts";
import { REVIEW_FIELD_ERROR_MAP, ReviewFieldErrors } from "./errors.ts";
import { ReviewsService } from "./service.ts";

type PublicReviewContext = Context<Env, "/:clientPath/*">;
type AdminReviewContext = Context<AuthContextEnv>;
type AdminReviewItemContext = Context<
  AuthContextEnv,
  "/:clientPath/admin/reviews/:id"
>;

export class ReviewsController {
  static routes(): Hono<AuthContextEnv> {
    const router = new Hono<AuthContextEnv>();

    /**
     * @name POST /api/:clientPath/review
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "MESSAGE_REQUIRED" | "MESSAGE_TOO_SHORT" | "MESSAGE_TOO_LONG" | "NAME_TOO_LONG" | "CONTACT_TOO_LONG" | "INVALID_INPUT" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
     * @returns {Response} 429 - { errorCode: "GLOBAL_TOO_MANY_REQUESTS" }
     */
    router.post(
      "/:clientPath/review",
      rateLimit({ windowMs: 10 * 60 * 1000, limit: 10 }),
      ReviewsController.create
    );

    /**
     * @name GET /api/:clientPath/admin/reviews
     * @returns {Response} 200 - ReviewPageDto
     * @returns {Response} 400 - { errorCode: "SEARCH_TOO_LONG" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/reviews",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.reviews),
      ReviewsController.list
    );

    /**
     * @name GET /api/:clientPath/admin/reviews/:id
     * @returns {Response} 200 - ReviewDto
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "REVIEW_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/admin/reviews/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.reviews),
      ReviewsController.getById
    );

    /**
     * @name DELETE /api/:clientPath/admin/reviews/:id
     * @returns {Response} 204 - No Content
     * @returns {Response} 400 - { errorCode: "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "REVIEW_NOT_FOUND" }
     */
    router.delete(
      "/:clientPath/admin/reviews/:id",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.reviews),
      ReviewsController.delete
    );

    /**
     * @name POST /api/:clientPath/admin/reviews/delete
     * @returns {Response} 200 - { deleted: number }
     * @returns {Response} 400 - { errorCode: "NO_IDS_PROVIDED" | "TOO_MANY_IDS" | "INVALID_INPUT" }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/reviews/delete",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.reviews),
      ReviewsController.deleteByIds
    );

    /**
     * @name POST /api/:clientPath/admin/reviews/delete-all
     * @returns {Response} 200 - { deleted: number }
     * @returns {Response} 401 - { errorCode: "UNAUTHORIZED" | "TOKEN_EXPIRED" }
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" | "INSUFFICIENT_PERMISSIONS" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" }
     */
    router.post(
      "/:clientPath/admin/reviews/delete-all",
      AuthController.requireAuth,
      AuthController.requirePermission(USER_PERMISSIONS.reviews),
      ReviewsController.deleteAll
    );

    return router;
  }

  static async create(c: PublicReviewContext): Promise<Response> {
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

    const result = await ReviewsService.create(
      c.req.param("clientPath"),
      input
    );
    return handleResult(c, result);
  }

  static async list(c: AdminReviewContext): Promise<Response> {
    const parsed = parseInput(
      listReviewsQuerySchema,
      c.req.query(),
      REVIEW_FIELD_ERROR_MAP,
      ReviewFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await ReviewsService.list(c.get("clientId"), parsed.value);
    return handleResult(c, result);
  }

  static async getById(c: AdminReviewItemContext): Promise<Response> {
    const parsed = parseInput(
      reviewIdParamSchema,
      { id: c.req.param("id") },
      REVIEW_FIELD_ERROR_MAP,
      ReviewFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await ReviewsService.getById(
      c.get("clientId"),
      parsed.value.id
    );
    return handleResult(c, result);
  }

  static async delete(c: AdminReviewItemContext): Promise<Response> {
    const parsed = parseInput(
      reviewIdParamSchema,
      { id: c.req.param("id") },
      REVIEW_FIELD_ERROR_MAP,
      ReviewFieldErrors.InvalidInput
    );
    if (!parsed.isSuccess) {
      return handleResult(c, parsed);
    }

    const result = await ReviewsService.delete(
      c.get("clientId"),
      parsed.value.id
    );
    return handleResult(c, result);
  }

  static async deleteByIds(c: AdminReviewContext): Promise<Response> {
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

    const result = await ReviewsService.deleteByIds(
      c.get("clientId"),
      parsed.value.ids
    );
    return handleResult(c, result);
  }

  static async deleteAll(c: AdminReviewContext): Promise<Response> {
    const result = await ReviewsService.deleteAll(c.get("clientId"));
    return handleResult(c, result);
  }
}
