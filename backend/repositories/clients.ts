import { asc, eq } from "drizzle-orm";
import { db } from "../lib/db.ts";
import { clients } from "../models/clients.ts";

export type Client = typeof clients.$inferSelect;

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

  static async insert(values: InsertClientValues): Promise<Client> {
    const [row] = await db.insert(clients).values(values).returning();
    return row;
  }

  static async update(
    currentId: string,
    patch: UpdateClientPatch
  ): Promise<Client | null> {
    const [row] = await db
      .update(clients)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(clients.id, currentId))
      .returning();
    return row ?? null;
  }

  static async deleteClient(id: string): Promise<void> {
    await db.delete(clients).where(eq(clients.id, id));
  }
}
