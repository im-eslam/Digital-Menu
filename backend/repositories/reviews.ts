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
import { db } from "../lib/db.ts";
import { reviews, type Review } from "../models/reviews.ts";

export type InsertReviewValues = {
  clientId: string;
  name: string;
  contact: string;
  message: string;
};

export class ReviewRepository {
  static async getById(clientId: string, id: number): Promise<Review | null> {
    const [row] = await db
      .select()
      .from(reviews)
      .where(and(eq(reviews.clientId, clientId), eq(reviews.id, id)))
      .limit(1);

    return row ?? null;
  }

  static async listPage(
    clientId: string,
    options: { search?: string; page: number; perPage: number }
  ): Promise<{ total: number; rows: Review[] }> {
    const where = ReviewRepository.buildFilter(clientId, options.search);

    const [[{ total }], rows] = await Promise.all([
      db.select({ total: count() }).from(reviews).where(where),
      db
        .select()
        .from(reviews)
        .where(where)
        .orderBy(desc(reviews.createdAt), desc(reviews.id))
        .limit(options.perPage)
        .offset((options.page - 1) * options.perPage),
    ]);

    return { total, rows };
  }

  static async insert(values: InsertReviewValues): Promise<void> {
    await db.insert(reviews).values(values);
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
