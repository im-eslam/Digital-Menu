import { asc, eq } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import { clients, type Client } from "../models/clients/clients.ts";

export type InsertClientValues = {
  id: string;
  name: string;
  path: string;
  isActive?: boolean;
};

export type UpdateClientPatch = Partial<
  Pick<Client, "id" | "name" | "path" | "isActive">
>;

export class ClientRepository {
  static async listAll(executor: DbExecutor = db): Promise<Client[]> {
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
    currentId: string,
    patch: UpdateClientPatch,
    executor: DbExecutor = db
  ): Promise<Client | null> {
    const [row] = await executor
      .update(clients)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(clients.id, currentId))
      .returning();
    return row ?? null;
  }

  static async delete(id: string, executor: DbExecutor = db): Promise<void> {
    await executor.delete(clients).where(eq(clients.id, id));
  }
}
