import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  or,
  type SQL,
} from "drizzle-orm";
import { fail, ok, type Result } from "../../common/results.ts";
import { db } from "../../db.ts";
import { CLIENT_LIMITS, clients, reviews } from "../../schema/_index.ts";
import type { ReviewDto, ReviewPageDto } from "./dtos/review-read-dto.ts";
import type {
  CreateReviewInput,
  DeleteReviewsInput,
  ListReviewsQuery,
  ReviewIdParam,
} from "./dtos/review-write-dto.ts";
import { ReviewErrors } from "./errors.ts";

type ReviewRow = typeof reviews.$inferSelect;

export class ReviewService {
  static async create(
    clientId: string,
    input: CreateReviewInput
  ): Promise<Result> {
    const [client] = await db
      .select({ isActive: clients.isActive })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);

    if (!client) {
      return fail(ReviewErrors.ClientNotFound, `client ${clientId} not found`);
    }
    if (!client.isActive) {
      return fail(ReviewErrors.ClientInactive, `client ${clientId} inactive`);
    }

    await db.insert(reviews).values({ clientId, ...input });
    return ok();
  }

  static async list(
    clientId: string,
    query: ListReviewsQuery
  ): Promise<Result<ReviewPageDto>> {
    const where = ReviewService.buildFilter(clientId, query.q);

    const [[{ total }], rows] = await Promise.all([
      db.select({ total: count() }).from(reviews).where(where),
      db
        .select()
        .from(reviews)
        .where(where)
        .orderBy(desc(reviews.createdAt), desc(reviews.id))
        .limit(query.perPage)
        .offset((query.page - 1) * query.perPage),
    ]);

    return ok({
      items: rows.map(ReviewService.toReview),
      page: query.page,
      perPage: query.perPage,
      total,
      totalPages: Math.ceil(total / query.perPage),
    });
  }

  static async getById(
    clientId: string,
    id: ReviewIdParam["id"]
  ): Promise<Result<ReviewDto>> {
    const [row] = await db
      .select()
      .from(reviews)
      .where(and(eq(reviews.clientId, clientId), eq(reviews.id, id)))
      .limit(1);

    if (!row) {
      return fail(
        ReviewErrors.ReviewNotFound,
        `review ${id} not found for client ${clientId}`
      );
    }
    return ok(ReviewService.toReview(row));
  }

  static async deleteByIds(
    clientId: string,
    ids: DeleteReviewsInput["ids"]
  ): Promise<Result<{ deleted: number }>> {
    const deleted = await db
      .delete(reviews)
      .where(and(eq(reviews.clientId, clientId), inArray(reviews.id, ids)))
      .returning({ id: reviews.id });

    return ok({ deleted: deleted.length });
  }

  static async deleteAll(
    clientId: string
  ): Promise<Result<{ deleted: number }>> {
    const deleted = await db
      .delete(reviews)
      .where(eq(reviews.clientId, clientId))
      .returning({ id: reviews.id });

    return ok({ deleted: deleted.length });
  }

  private static buildFilter(
    clientId: string,
    search?: string
  ): SQL | undefined {
    const inClient = eq(reviews.clientId, clientId);
    if (!search) return inClient;

    const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    return and(
      inClient,
      or(
        ilike(reviews.name, pattern),
        ilike(reviews.contact, pattern),
        ilike(reviews.message, pattern)
      )
    );
  }

  private static toReview(row: ReviewRow): ReviewDto {
    return {
      id: row.id,
      name: row.name,
      contact: row.contact,
      message: row.message,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
