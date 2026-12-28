import { asc, eq, inArray, sql } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";
import { clients, type Client } from "../models/clients.ts";
import { hasDefinedValues } from "./_helpers.ts";

export type InsertClientValues = Omit<
  typeof clients.$inferInsert,
  "createdAt" | "updatedAt"
>;

export type UpdateClientPatch = Partial<
  Pick<Client, "id" | "name" | "path" | "isActive">
>;
export type UpdateClientEntry = {
  id: string;
  patch: UpdateClientPatch;
};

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

  static async insertMany(
    values: readonly InsertClientValues[],
    executor: DbExecutor = db
  ): Promise<Client[]> {
    if (values.length === 0) return [];

    return executor
      .insert(clients)
      .values([...values])
      .returning();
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

  static async updateMany(
    entries: readonly UpdateClientEntry[],
    executor: DbExecutor = db
  ): Promise<Client[]> {
    if (entries.length === 0) return [];

    const updated: Client[] = [];
    for (const entry of entries) {
      const row = await ClientRepository.update(
        entry.id,
        entry.patch,
        executor
      );
      if (row !== null) updated.push(row);
    }
    return updated;
  }

  static async setActive(
    id: string,
    isActive: boolean,
    executor: DbExecutor = db
  ): Promise<Client | null> {
    return ClientRepository.update(id, { isActive }, executor);
  }

  static async delete(id: string, executor: DbExecutor = db): Promise<boolean> {
    const rows = await executor
      .delete(clients)
      .where(eq(clients.id, id))
      .returning({ id: clients.id });
    return rows.length > 0;
  }

  static async deleteMany(
    ids: readonly string[],
    executor: DbExecutor = db
  ): Promise<number> {
    if (ids.length === 0) return 0;

    const rows = await executor
      .delete(clients)
      .where(inArray(clients.id, [...ids]))
      .returning({ id: clients.id });
    return rows.length;
  }

  static async deleteAll(executor: DbExecutor = db): Promise<number> {
    const rows = await executor.delete(clients).returning({ id: clients.id });
    return rows.length;
  }
}
