import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "../lib/db.ts";
import { users } from "../models/_index.ts";

export type User = typeof users.$inferSelect;

export async function getAllUsers(): Promise<User[]> {
  return db
    .select()
    .from(users)
    .orderBy(desc(users.isMaster), asc(users.clientId), asc(users.username));
}

export async function getUsersByUsername(username: string): Promise<User[]> {
  return db.select().from(users).where(eq(users.username, username));
}

export async function getUsersByClient(clientId: string): Promise<User[]> {
  return db
    .select()
    .from(users)
    .where(and(eq(users.clientId, clientId), eq(users.isMaster, false)))
    .orderBy(asc(users.username), asc(users.id));
}

export async function getMasterUser(): Promise<User | null> {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.isMaster, true))
    .limit(1);
  return row ?? null;
}

export async function getUserById(id: number): Promise<User | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}

export async function getUserByClientAndUsername(
  clientId: string,
  username: string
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

export async function insertUser(values: {
  clientId: string | null;
  username: string;
  passwordHash: string;
  language: string;
  isMaster?: boolean;
  permissions?: number;
}): Promise<User> {
  const [row] = await db.insert(users).values(values).returning();
  return row;
}

export async function updateUser(
  id: number,
  patch: Partial<
    Pick<User, "username" | "language" | "passwordHash" | "permissions">
  >
): Promise<User | null> {
  const [row] = await db
    .update(users)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(users.id, id))
    .returning();
  return row ?? null;
}

export async function deleteUsers(ids: number | number[]): Promise<number> {
  const idList = Array.isArray(ids) ? ids : [ids];
  if (idList.length === 0) {
    return 0;
  }

  const rows = await db
    .delete(users)
    .where(inArray(users.id, idList))
    .returning({ id: users.id });
  return rows.length;
}
