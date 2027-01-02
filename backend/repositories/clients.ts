import { asc, eq, sql } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import { clients, type Client } from "../models/clients.ts";
import { hasDefinedValues } from "./_lib.ts";

export type InsertClientValues = Omit<
  typeof clients.$inferInsert,
  "createdAt" | "updatedAt"
>;

export type UpdateClientPatch = Partial<
  Pick<Client, "id" | "name" | "path" | "isActive">
>;

export class ClientRepository {
  static async list(executor: DbExecutor = db): Promise<Client[]> {
    return executor.select().from(clients).orderBy(asc(clients.id));
  }

  static async getById(
    id: string,
    executor: DbExecutor = db
  ): Promise<Client | null> {
    const [row] = await executor
      .select()
      .from(clients)
      .where(eq(clients.id, id))
      .limit(1);
    return row ?? null;
  }

  static async getByPath(
    path: string,
    executor: DbExecutor = db
  ): Promise<Client | null> {
    if (path.includes("\0")) return null;

    const [row] = await executor
      .select()
      .from(clients)
      .where(eq(clients.path, path))
      .limit(1);
    return row ?? null;
  }

  static async insert(
    values: InsertClientValues,
    executor: DbExecutor = db
  ): Promise<Client> {
    const [row] = await executor.insert(clients).values(values).returning();
    return row;
  }

  static async update(
    id: string,
    patch: UpdateClientPatch,
    executor: DbExecutor = db
  ): Promise<Client | null> {
    if (!hasDefinedValues(patch)) {
      return ClientRepository.getById(id, executor);
    }

    const [row] = await executor
      .update(clients)
      .set({ ...patch, updatedAt: sql`clock_timestamp()` })
      .where(eq(clients.id, id))
      .returning();
    return row ?? null;
  }

  static async delete(id: string, executor: DbExecutor = db): Promise<boolean> {
    const rows = await executor
      .delete(clients)
      .where(eq(clients.id, id))
      .returning({ id: clients.id });
    return rows.length > 0;
  }
}
