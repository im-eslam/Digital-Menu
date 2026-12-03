import { and, count, desc, eq, ilike, isNull, or } from "drizzle-orm";
import { fail, ok, type Result } from "../../common/results.ts";
import { db } from "../../data/db.ts";
import { reviews } from "../../data/schema.ts";
import type {
  ReviewCreatedResponse,
  ReviewItem,
  ReviewListResponse,
} from "./dtos/reviews-read-dto.ts";
import type {
  CreateReviewInput,
  ListReviewsQuery,
} from "./dtos/reviews-write-dto.ts";
import { ReviewErrors } from "./errors.ts";

type ReviewRow = typeof reviews.$inferSelect;

class ReviewRepository {
  private static activeFilter(clientSlug: string, search?: string) {
    const tenantActive = and(
      eq(reviews.clientSlug, clientSlug),
      isNull(reviews.deletedAt)
    );

    if (!search) {
      return tenantActive;
    }

    const escaped = search.replace(/[\\%_]/g, "\\$&");
    const pattern = `%${escaped}%`;
    return and(
      tenantActive,
      or(
        ilike(reviews.name, pattern),
        ilike(reviews.contact, pattern),
        ilike(reviews.message, pattern)
      )
    );
  }

  static async create(values: {
    clientSlug: string;
    name: string;
    contact: string;
    message: string;
  }): Promise<{ id: number }> {
    const [created] = await db
      .insert(reviews)
      .values(values)
      .returning({ id: reviews.id });
    return created;
  }

  static async countActive(
    clientSlug: string,
    search?: string
  ): Promise<number> {
    const [{ total }] = await db
      .select({ total: count() })
      .from(reviews)
      .where(ReviewRepository.activeFilter(clientSlug, search));
    return total;
  }

  static async findActivePage(
    clientSlug: string,
    options: { search?: string; limit: number; offset: number }
  ): Promise<ReviewRow[]> {
    return db
      .select()
      .from(reviews)
      .where(ReviewRepository.activeFilter(clientSlug, options.search))
      .orderBy(desc(reviews.createdAt), desc(reviews.id))
      .limit(options.limit)
      .offset(options.offset);
  }

  static async softDeleteActiveById(
    clientSlug: string,
    id: number
  ): Promise<boolean> {
    const now = new Date();
    const updated = await db
      .update(reviews)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(
          eq(reviews.id, id),
          eq(reviews.clientSlug, clientSlug),
          isNull(reviews.deletedAt)
        )
      )
      .returning({ id: reviews.id });
    return updated.length > 0;
  }
}

export class ReviewService {
  static async create(
    clientSlug: string,
    clientIsActive: boolean,
    input: CreateReviewInput
  ): Promise<Result<ReviewCreatedResponse>> {
    if (!clientIsActive) {
      return fail(ReviewErrors.ClientInactive);
    }

    if (input.website.trim().length > 0) {
      return ok({ id: null });
    }

    const created = await ReviewRepository.create({
      clientSlug,
      name: input.name,
      contact: input.contact,
      message: input.message,
    });
    return ok({ id: created.id });
  }

  static async list(
    clientSlug: string,
    query: ListReviewsQuery
  ): Promise<Result<ReviewListResponse>> {
    const total = await ReviewRepository.countActive(clientSlug, query.q);
    const totalPages = total === 0 ? 0 : Math.ceil(total / query.perPage);
    const offset = (query.page - 1) * query.perPage;

    const rows =
      offset >= total
        ? []
        : await ReviewRepository.findActivePage(clientSlug, {
            search: query.q,
            limit: query.perPage,
            offset,
          });

    return ok({
      items: rows.map(ReviewService.toItem),
      page: query.page,
      perPage: query.perPage,
      total,
      totalPages,
    });
  }

  static async remove(clientSlug: string, id: number): Promise<Result> {
    const deleted = await ReviewRepository.softDeleteActiveById(clientSlug, id);
    if (!deleted) {
      return fail(ReviewErrors.NotFound);
    }
    return ok();
  }

  private static toItem(row: ReviewRow): ReviewItem {
    return {
      id: row.id,
      name: row.name,
      contact: row.contact,
      message: row.message,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
