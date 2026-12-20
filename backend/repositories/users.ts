import { and, asc, desc, eq, ne, or } from "drizzle-orm";
import { db } from "../lib/db.ts";
import { users } from "../models/users.ts";

export type User = typeof users.$inferSelect;

export type InsertUserValues = {
  clientId: string | null;
  username: string;
  passwordHash: string;
  language: string;
  isMaster?: boolean;
  permissions?: number;
};

export type UpdateUserPatch = Partial<
  Pick<User, "username" | "language" | "passwordHash" | "permissions">
>;

export class UserRepository {
  static async listAll(): Promise<User[]> {
    return db
      .select()
      .from(users)
      .orderBy(desc(users.isMaster), asc(users.clientId), asc(users.username));
  }

  static async listByClient(clientId: string): Promise<User[]> {
    return db
      .select()
      .from(users)
      .where(and(eq(users.clientId, clientId), eq(users.isMaster, false)))
      .orderBy(asc(users.username), asc(users.id));
  }

  static async getById(id: number): Promise<User | null> {
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row ?? null;
  }

  static async getByUsername(
    username: string,
    clientId: string,
    options?: { includeMaster?: boolean }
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

    const [row] = await db.select().from(users).where(where).limit(1);
    return row ?? null;
  }

  static async getMaster(): Promise<User | null> {
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.isMaster, true))
      .limit(1);
    return row ?? null;
  }

  static async isUsernameTaken(
    username: string,
    clientId: string,
    options?: { excludeId?: number; includeMaster?: boolean }
  ): Promise<boolean> {
    const tenantConditions = [
      eq(users.clientId, clientId),
      eq(users.username, username),
      eq(users.isMaster, false),
    ];
    if (options?.excludeId !== undefined) {
      tenantConditions.push(ne(users.id, options.excludeId));
    }

    const tenantMatch = and(...tenantConditions);
    const masterMatch = and(
      eq(users.isMaster, true),
      eq(users.username, username)
    );
    const where = options?.includeMaster
      ? or(tenantMatch, masterMatch)
      : tenantMatch;

    const [row] = await db
      .select({ id: users.id })
      .from(users)
      .where(where)
      .limit(1);
    return row !== undefined;
  }

  static async isUsernameTakenByAnyTenant(
    username: string,
    excludeId?: number
  ): Promise<boolean> {
    const conditions = [
      eq(users.username, username),
      eq(users.isMaster, false),
    ];
    if (excludeId !== undefined) {
      conditions.push(ne(users.id, excludeId));
    }

    const where = and(...conditions);

    const [row] = await db
      .select({ id: users.id })
      .from(users)
      .where(where)
      .limit(1);
    return row !== undefined;
  }

  static async insert(values: InsertUserValues): Promise<User> {
    const [row] = await db.insert(users).values(values).returning();
    return row;
  }

  static async update(
    id: number,
    patch: UpdateUserPatch
  ): Promise<User | null> {
    const [row] = await db
      .update(users)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();
    return row ?? null;
  }

  static async delete(id: number, clientId?: string): Promise<boolean> {
    const conditions = [eq(users.id, id)];
    if (clientId !== undefined) {
      conditions.push(eq(users.clientId, clientId), eq(users.isMaster, false));
    }

    const where = and(...conditions);

    const rows = await db
      .delete(users)
      .where(where)
      .returning({ id: users.id });
    return rows.length > 0;
  }
}
