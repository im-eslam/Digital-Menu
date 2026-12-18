import { asc, eq } from "drizzle-orm";
import { db } from "../lib/db.ts";
import { clients } from "../models/clients.ts";

export type Client = typeof clients.$inferSelect;

export async function getAllClients(): Promise<Client[]> {
  return db.select().from(clients).orderBy(asc(clients.id));
}

export async function getClientById(id: string): Promise<Client | null> {
  const [row] = await db
    .select()
    .from(clients)
    .where(eq(clients.id, id))
    .limit(1);
  return row ?? null;
}

export async function getClientByPath(path: string): Promise<Client | null> {
  const [row] = await db
    .select()
    .from(clients)
    .where(eq(clients.path, path))
    .limit(1);
  return row ?? null;
}

export async function insertClient(
  id: string,
  name: string,
  path: string
): Promise<void> {
  await db.insert(clients).values({ id, name, path });
}

export async function updateClient(
  currentId: string,
  patch: { name?: string; id?: string; path?: string }
): Promise<void> {
  await db
    .update(clients)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(clients.id, currentId));
}

export async function setClientActive(
  id: string,
  isActive: boolean
): Promise<void> {
  await db
    .update(clients)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(clients.id, id));
}

export async function deleteClient(id: string): Promise<void> {
  await db.delete(clients).where(eq(clients.id, id));
}
