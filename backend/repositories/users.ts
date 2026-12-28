import { and, asc, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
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
export type UpdateUserEntry = {
  id: number;
  patch: UpdateUserPatch;
};

export class UserRepository {
  static async listAll(executor: DbExecutor = db): Promise<User[]> {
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
    options?: { includeMaster?: boolean },
    executor: DbExecutor = db
  ): Promise<User | null> {
    const tenantMatch = and(
      eq(users.clientId, clientId),
      eq(users.username, username),
      eq(users.isMaster, false)
    );
    const masterMatch = and(
      eq(users.isMaster, true),
      eq(users.username, username)
    );
    const where = options?.includeMaster
      ? or(tenantMatch, masterMatch)
      : tenantMatch;

    const [row] = await executor.select().from(users).where(where).limit(1);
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

  static async insertMany(
    values: readonly InsertUserValues[],
    executor: DbExecutor = db
  ): Promise<User[]> {
    if (values.length === 0) return [];

    return executor
      .insert(users)
      .values([...values])
      .returning();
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

  static async updateMany(
    entries: readonly UpdateUserEntry[],
    executor: DbExecutor = db
  ): Promise<User[]> {
    if (entries.length === 0) return [];

    const updated: User[] = [];
    for (const entry of entries) {
      const row = await UserRepository.update(entry.id, entry.patch, executor);
      if (row !== null) updated.push(row);
    }
    return updated;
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

  static async deleteMany(
    ids: readonly number[],
    clientId?: string,
    executor: DbExecutor = db
  ): Promise<number> {
    if (ids.length === 0) return 0;

    const conditions = [inArray(users.id, [...ids])];
    if (clientId !== undefined) {
      conditions.push(eq(users.clientId, clientId), eq(users.isMaster, false));
    }

    const rows = await executor
      .delete(users)
      .where(and(...conditions))
      .returning({ id: users.id });
    return rows.length;
  }
}
