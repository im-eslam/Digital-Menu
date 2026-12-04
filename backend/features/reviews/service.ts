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
import { db } from "../../data/db.ts";
import { clients, reviews } from "../../data/schema.ts";
import type { ReviewDto, ReviewPageDto } from "./dtos/review-read-dto.ts";
import type {
  CreateReviewInput,
  ListReviewsQuery,
} from "./dtos/review-write-dto.ts";
import { ReviewErrors } from "./errors.ts";

type ReviewRow = typeof reviews.$inferSelect;

export class ReviewService {
  static async create(
    clientSlug: string,
    input: CreateReviewInput
  ): Promise<Result> {
    const [client] = await db
      .select({ isActive: clients.isActive })
      .from(clients)
      .where(eq(clients.slug, clientSlug))
      .limit(1);

    if (!client) {
      return fail(
        ReviewErrors.ClientNotFound,
        `client ${clientSlug} not found`
      );
    }
    if (!client.isActive) {
      return fail(ReviewErrors.ClientInactive, `client ${clientSlug} inactive`);
    }

    await db.insert(reviews).values({
      clientSlug,
      name: input.name,
      contact: input.contact,
      message: input.message,
    });

    return ok();
  }

  static async findById(
    clientSlug: string,
    id: number
  ): Promise<Result<ReviewDto>> {
    const [row] = await db
      .select()
      .from(reviews)
      .where(and(eq(reviews.clientSlug, clientSlug), eq(reviews.id, id)))
      .limit(1);

    if (!row) {
      return fail(
        ReviewErrors.ReviewNotFound,
        `review ${id} not found for client ${clientSlug}`
      );
    }

    return ok(ReviewService.toReview(row));
  }

  static async list(
    clientSlug: string,
    query: ListReviewsQuery
  ): Promise<Result<ReviewPageDto>> {
    const where = ReviewService.buildSearchFilter(clientSlug, query.q);

    const [{ total }] = await db
      .select({ total: count() })
      .from(reviews)
      .where(where);

    const totalPages = Math.ceil(total / query.perPage);
    const offset = (query.page - 1) * query.perPage;

    const rows =
      offset >= total
        ? []
        : await db
            .select()
            .from(reviews)
            .where(where)
            .orderBy(desc(reviews.createdAt), desc(reviews.id))
            .limit(query.perPage)
            .offset(offset);

    return ok({
      items: rows.map(ReviewService.toReview),
      page: query.page,
      perPage: query.perPage,
      total,
      totalPages,
    });
  }

  static async deleteByIds(
    clientSlug: string,
    ids: number[]
  ): Promise<Result<{ deleted: number }>> {
    const deleted = await db
      .delete(reviews)
      .where(and(eq(reviews.clientSlug, clientSlug), inArray(reviews.id, ids)))
      .returning({ id: reviews.id });

    return ok({ deleted: deleted.length });
  }

  static async deleteAll(
    clientSlug: string
  ): Promise<Result<{ deleted: number }>> {
    const deleted = await db
      .delete(reviews)
      .where(eq(reviews.clientSlug, clientSlug))
      .returning({ id: reviews.id });

    return ok({ deleted: deleted.length });
  }

  private static buildSearchFilter(
    clientSlug: string,
    search?: string
  ): SQL | undefined {
    const scopeFilter = eq(reviews.clientSlug, clientSlug);
    if (!search) {
      return scopeFilter;
    }

    const escaped = search.replace(/[\\%_]/g, "\\$&");
    const pattern = `%${escaped}%`;
    return and(
      scopeFilter,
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
