import { eq } from "drizzle-orm";
import { db } from "../../lib/db.ts";
import { clients } from "../../schema/_index.ts";

export type Client = typeof clients.$inferSelect;

export async function getClientById(id: string): Promise<Client | null> {
  const [row] = await db
    .select()
    .from(clients)
    .where(eq(clients.id, id))
    .limit(1);
  return row ?? null;
}
