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
import { Result } from "../../common/returns.ts";
import { db } from "../../lib/db.ts";
import { clients } from "../../models/clients.ts";
import { reviews } from "../../models/reviews.ts";
import type { ReviewDto, ReviewPageDto } from "./dtos/review-read-dto.ts";
import type {
  CreateReviewInput,
  DeleteReviewsInput,
  ListReviewsQuery,
  ReviewIdParam,
} from "./dtos/review-write-dto.ts";
import { ReviewErrors } from "./errors.ts";

type ReviewRow = typeof reviews.$inferSelect;
type ClientRow = typeof clients.$inferSelect;

function toReview(row: ReviewRow): ReviewDto {
  return {
    id: row.id,
    name: row.name,
    contact: row.contact,
    message: row.message,
    createdAt: row.createdAt.toISOString(),
  };
}

class ReviewRepository {
  static async getClientByPath(path: string): Promise<ClientRow | null> {
    const [row] = await db.select().from(clients).where(eq(clients.path, path));

    return row ?? null;
  }

  static async getById(
    clientId: string,
    id: number
  ): Promise<ReviewRow | null> {
    const [row] = await db
      .select()
      .from(reviews)
      .where(and(eq(reviews.clientId, clientId), eq(reviews.id, id)))
      .limit(1);

    return row ?? null;
  }

  static async listPage(
    clientId: string,
    search: string | undefined,
    perPage: number,
    page: number
  ): Promise<{ total: number; rows: ReviewRow[] }> {
    const where = ReviewRepository.buildFilter(clientId, search);

    const [[{ total }], rows] = await Promise.all([
      db.select({ total: count() }).from(reviews).where(where),
      db
        .select()
        .from(reviews)
        .where(where)
        .orderBy(desc(reviews.createdAt), desc(reviews.id))
        .limit(perPage)
        .offset((page - 1) * perPage),
    ]);

    return { total, rows };
  }

  static async insert(
    clientId: string,
    input: CreateReviewInput
  ): Promise<void> {
    await db.insert(reviews).values({ clientId, ...input });
  }

  static async deleteByIds(clientId: string, ids: number[]): Promise<number> {
    const deleted = await db
      .delete(reviews)
      .where(and(eq(reviews.clientId, clientId), inArray(reviews.id, ids)))
      .returning({ id: reviews.id });

    return deleted.length;
  }

  static async deleteAll(clientId: string): Promise<number> {
    const deleted = await db
      .delete(reviews)
      .where(eq(reviews.clientId, clientId))
      .returning({ id: reviews.id });

    return deleted.length;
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
}

export class ReviewService {
  static async create(
    clientPath: string,
    input: CreateReviewInput
  ): Promise<Result> {
    const client = await ReviewRepository.getClientByPath(clientPath);

    if (!client) {
      return Result.fail(
        ReviewErrors.ClientNotFound,
        `client ${clientPath} not found`
      );
    }
    if (!client.isActive) {
      return Result.fail(
        ReviewErrors.ClientInactive,
        `client ${clientPath} inactive`
      );
    }

    await ReviewRepository.insert(client.id, input);
    return Result.ok();
  }

  static async list(
    clientPath: string,
    query: ListReviewsQuery
  ): Promise<Result<ReviewPageDto>> {
    const client = await ReviewRepository.getClientByPath(clientPath);
    if (!client) {
      return Result.fail(
        ReviewErrors.ClientNotFound,
        `client ${clientPath} not found`
      );
    }

    const { total, rows } = await ReviewRepository.listPage(
      client.id,
      query.q,
      query.perPage,
      query.page
    );

    return Result.ok({
      items: rows.map(toReview),
      page: query.page,
      perPage: query.perPage,
      total,
      totalPages: Math.ceil(total / query.perPage),
    });
  }

  static async getById(
    clientPath: string,
    id: ReviewIdParam["id"]
  ): Promise<Result<ReviewDto>> {
    const client = await ReviewRepository.getClientByPath(clientPath);
    if (!client) {
      return Result.fail(
        ReviewErrors.ClientNotFound,
        `client ${clientPath} not found`
      );
    }

    const row = await ReviewRepository.getById(client.id, id);
    if (!row) {
      return Result.fail(
        ReviewErrors.ReviewNotFound,
        `review ${id} not found for client ${clientPath}`
      );
    }
    return Result.ok(toReview(row));
  }

  static async deleteByIds(
    clientPath: string,
    ids: DeleteReviewsInput["ids"]
  ): Promise<Result<{ deleted: number }>> {
    const client = await ReviewRepository.getClientByPath(clientPath);
    if (!client) {
      return Result.fail(
        ReviewErrors.ClientNotFound,
        `client ${clientPath} not found`
      );
    }

    const deleted = await ReviewRepository.deleteByIds(client.id, ids);
    return Result.ok({ deleted });
  }

  static async deleteAll(
    clientPath: string
  ): Promise<Result<{ deleted: number }>> {
    const client = await ReviewRepository.getClientByPath(clientPath);
    if (!client) {
      return Result.fail(
        ReviewErrors.ClientNotFound,
        `client ${clientPath} not found`
      );
    }

    const deleted = await ReviewRepository.deleteAll(client.id);
    return Result.ok({ deleted });
  }
}
