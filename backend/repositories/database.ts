import { sql } from "drizzle-orm";
import { db } from "../lib/db.ts";

export async function checkConnection(): Promise<void> {
  await db.execute(sql`select 1`);
}

export async function resetSchema(): Promise<void> {
  await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
  await db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
  await db.execute(sql`CREATE SCHEMA public`);
}
