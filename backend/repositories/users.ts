import { and, asc, desc, eq, ne, or, sql } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import { users, type User } from "../models/users.ts";
import { hasDefinedValues } from "./_helpers.ts";

export type InsertUserValues = Omit<
  typeof users.$inferInsert,
  "createdAt" | "updatedAt"
>;

export type UpdateUserPatch = Partial<
  Pick<User, "username" | "language" | "passwordHash" | "permissions">
>;

export class UserRepository {
  static async list(executor: DbExecutor = db): Promise<User[]> {
    return executor
      .select()
      .from(users)
      .orderBy(desc(users.isMaster), asc(users.clientId), asc(users.username));
  }

  static async listByClient(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<User[]> {
    return executor
      .select()
      .from(users)
      .where(and(eq(users.clientId, clientId), eq(users.isMaster, false)))
      .orderBy(asc(users.username), asc(users.id));
  }

  static async getById(
    id: number,
    executor: DbExecutor = db
  ): Promise<User | null> {
    const [row] = await executor
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row ?? null;
  }

  static async getByUsername(
    username: string,
    clientId: string,
    executor: DbExecutor = db
  ): Promise<User | null> {
    const [row] = await executor
      .select()
      .from(users)
      .where(
        and(
          eq(users.clientId, clientId),
          eq(users.username, username),
          eq(users.isMaster, false)
        )
      )
      .limit(1);
    return row ?? null;
  }

  static async getMaster(executor: DbExecutor = db): Promise<User | null> {
    const [row] = await executor
      .select()
      .from(users)
      .where(eq(users.isMaster, true))
      .limit(1);
    return row ?? null;
  }

  static async isUsernameTaken(
    username: string,
    options?: { clientId?: string | null; excludeId?: number },
    executor: DbExecutor = db
  ): Promise<boolean> {
    const scope =
      options?.clientId != null
        ? or(eq(users.clientId, options.clientId), eq(users.isMaster, true))
        : undefined;
    const exclude =
      options?.excludeId !== undefined
        ? ne(users.id, options.excludeId)
        : undefined;

    const [row] = await executor
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.username, username), scope, exclude))
      .limit(1);
    return row !== undefined;
  }

  static async insert(
    values: InsertUserValues,
    executor: DbExecutor = db
  ): Promise<User> {
    const [row] = await executor.insert(users).values(values).returning();
    return row;
  }

  static async update(
    id: number,
    patch: UpdateUserPatch,
    executor: DbExecutor = db
  ): Promise<User | null> {
    if (!hasDefinedValues(patch)) {
      return UserRepository.getById(id, executor);
    }

    const [row] = await executor
      .update(users)
      .set({ ...patch, updatedAt: sql`clock_timestamp()` })
      .where(eq(users.id, id))
      .returning();
    return row ?? null;
  }

  static async delete(
    id: number,
    clientId?: string,
    executor: DbExecutor = db
  ): Promise<boolean> {
    const conditions = [eq(users.id, id)];
    if (clientId !== undefined) {
      conditions.push(eq(users.clientId, clientId), eq(users.isMaster, false));
    }

    const rows = await executor
      .delete(users)
      .where(and(...conditions))
      .returning({ id: users.id });
    return rows.length > 0;
  }

  static async deleteAllByClient(
    clientId: string,
    executor: DbExecutor = db
  ): Promise<number> {
    const rows = await executor
      .delete(users)
      .where(and(eq(users.clientId, clientId), eq(users.isMaster, false)))
      .returning({ id: users.id });
    return rows.length;
  }
}
