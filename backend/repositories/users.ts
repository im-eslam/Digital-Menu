import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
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

  static async getById(id: number, clientId?: string): Promise<User | null> {
    const where =
      clientId !== undefined
        ? and(
            eq(users.id, id),
            eq(users.clientId, clientId),
            eq(users.isMaster, false)
          )
        : eq(users.id, id);

    const [row] = await db.select().from(users).where(where).limit(1);
    return row ?? null;
  }

  static async getByUsername(
    username: string,
    clientId: string
  ): Promise<User | null> {
    const [row] = await db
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

  static async getMaster(username?: string): Promise<User | null> {
    const where =
      username !== undefined
        ? and(
            eq(users.isMaster, true),
            isNull(users.clientId),
            eq(users.username, username)
          )
        : and(eq(users.isMaster, true), isNull(users.clientId));

    const [row] = await db.select().from(users).where(where).limit(1);
    return row ?? null;
  }

  static async isUsernameTaken(
    username: string,
    clientId: string,
    excludeId?: number
  ): Promise<boolean> {
    const conditions = [
      eq(users.clientId, clientId),
      eq(users.username, username),
      eq(users.isMaster, false),
    ];
    if (excludeId !== undefined) {
      conditions.push(ne(users.id, excludeId));
    }

    const [row] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(...conditions))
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
    const where =
      clientId !== undefined
        ? and(
            eq(users.id, id),
            eq(users.clientId, clientId),
            eq(users.isMaster, false)
          )
        : eq(users.id, id);

    const rows = await db
      .delete(users)
      .where(where)
      .returning({ id: users.id });
    return rows.length > 0;
  }
}
