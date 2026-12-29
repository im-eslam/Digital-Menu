import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import { reviews, type Review } from "../models/reviews.ts";

export type InsertReviewValues = Omit<typeof reviews.$inferInsert, "createdAt">;

export class ReviewRepository {
  static async list(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<Review[]> {
    return executor
      .select()
      .from(reviews)
      .where(eq(reviews.clientId, clientId))
      .orderBy(desc(reviews.createdAt), desc(reviews.id));
  }

  static async listPage(
    clientId: string,
    options: {
      search?: string;
      from?: Date;
      to?: Date;
      page: number;
      perPage: number;
    },
    executor: DbExecutor = db
  ): Promise<{ total: number; rows: Review[] }> {
    const where = ReviewRepository.buildFilter(clientId, options);

    const [[{ total }], rows] = await Promise.all([
      executor.select({ total: count() }).from(reviews).where(where),
      executor
        .select()
        .from(reviews)
        .where(where)
        .orderBy(desc(reviews.createdAt), desc(reviews.id))
        .limit(options.perPage)
        .offset((options.page - 1) * options.perPage),
    ]);

    return { total, rows };
  }

  static async getById(
    clientId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<Review | null> {
    const [row] = await executor
      .select()
      .from(reviews)
      .where(and(eq(reviews.clientId, clientId), eq(reviews.id, id)))
      .limit(1);

    return row ?? null;
  }

  static async insert(
    values: InsertReviewValues,
    executor: DbExecutor = db
  ): Promise<Review> {
    const [row] = await executor.insert(reviews).values(values).returning();
    return row;
  }

  static async delete(
    clientId: string,
    id: number,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const rows = await executor
      .delete(reviews)
      .where(and(eq(reviews.clientId, clientId), eq(reviews.id, id)))
      .returning({ id: reviews.id });

    return rows.length > 0;
  }

  static async deleteMany(
    clientId: string,
    ids: readonly number[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (ids.length === 0) return 0;

    const deleted = await executor
      .delete(reviews)
      .where(and(eq(reviews.clientId, clientId), inArray(reviews.id, [...ids])))
      .returning({ id: reviews.id });

    return deleted.length;
  }

  static async deleteAll(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<number> {
    const deleted = await executor
      .delete(reviews)
      .where(eq(reviews.clientId, clientId))
      .returning({ id: reviews.id });

    return deleted.length;
  }

  private static buildFilter(
    clientId: string,
    options: { search?: string; from?: Date; to?: Date }
  ): SQL | undefined {
    const conditions: SQL[] = [eq(reviews.clientId, clientId)];

    if (options.from !== undefined) {
      conditions.push(gte(reviews.createdAt, options.from));
    }
    if (options.to !== undefined) {
      conditions.push(lte(reviews.createdAt, options.to));
    }
    if (options.search) {
      const pattern = `%${options.search.replace(/[\\%_]/g, "\\$&")}%`;
      const textMatch = or(
        ilike(reviews.name, pattern),
        ilike(reviews.contact, pattern),
        ilike(reviews.message, pattern),
        sql`to_char(${reviews.createdAt}, 'YYYY-MM-DD') ILIKE ${pattern}`
      );
      if (textMatch) conditions.push(textMatch);
    }

    return and(...conditions);
  }
}
