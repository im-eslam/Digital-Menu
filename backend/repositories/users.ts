import { and, asc, desc, eq, ne, or } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import { users, type Language, type User } from "../models/users.ts";

export type InsertUserValues = {
  clientId: string | null;
  username: string;
  passwordHash: string;
  language: Language;
  isMaster?: boolean;
  permissions?: number;
};

export type UpdateUserPatch = Partial<
  Pick<User, "username" | "language" | "passwordHash" | "permissions">
>;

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
    options?: {
      clientId?: string | null;
      excludeId?: number;
      includeMaster?: boolean;
    },
    executor: DbExecutor = db
  ): Promise<boolean> {
    const tenantConditions = [
      eq(users.username, username),
      eq(users.isMaster, false),
    ];
    if (options?.clientId != null) {
      tenantConditions.push(eq(users.clientId, options.clientId));
    }
    if (options?.excludeId !== undefined) {
      tenantConditions.push(ne(users.id, options.excludeId));
    }

    const masterConditions = [
      eq(users.isMaster, true),
      eq(users.username, username),
    ];
    if (options?.excludeId !== undefined) {
      masterConditions.push(ne(users.id, options.excludeId));
    }

    const tenantMatch = and(...tenantConditions);
    const masterMatch = and(...masterConditions);
    const where = options?.includeMaster
      ? or(tenantMatch, masterMatch)
      : tenantMatch;

    const [row] = await executor
      .select({ id: users.id })
      .from(users)
      .where(where)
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
    const [row] = await executor
      .update(users)
      .set({ ...patch, updatedAt: new Date() })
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

    const where = and(...conditions);

    const rows = await executor
      .delete(users)
      .where(where)
      .returning({ id: users.id });
    return rows.length > 0;
  }
}
