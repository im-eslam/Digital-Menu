import { asc, eq } from "drizzle-orm";
import { db } from "../lib/db.ts";
import { clients } from "../models/clients.ts";

export type Client = typeof clients.$inferSelect;

export class ClientRepository {
  static async getAllClients(): Promise<Client[]> {
    return db.select().from(clients).orderBy(asc(clients.id));
  }

  static async getClientById(id: string): Promise<Client | null> {
    const [row] = await db
      .select()
      .from(clients)
      .where(eq(clients.id, id))
      .limit(1);
    return row ?? null;
  }

  static async getClientByPath(path: string): Promise<Client | null> {
    const [row] = await db
      .select()
      .from(clients)
      .where(eq(clients.path, path))
      .limit(1);
    return row ?? null;
  }

  static async insertClient(
    id: string,
    name: string,
    path: string
  ): Promise<void> {
    await db.insert(clients).values({ id, name, path });
  }

  static async updateClient(
    currentId: string,
    patch: { name?: string; id?: string; path?: string; isActive?: boolean }
  ): Promise<void> {
    await db
      .update(clients)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(clients.id, currentId));
  }

  static async deleteClient(id: string): Promise<void> {
    await db.delete(clients).where(eq(clients.id, id));
  }
}
