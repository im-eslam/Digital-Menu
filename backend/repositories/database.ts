import { sql } from "drizzle-orm";
import pg from "pg";
import { db } from "../lib/db.ts";

export async function checkConnection(): Promise<void> {
  await db.execute(sql`select 1`);
}

export async function resetSchema(connectionString: string): Promise<void> {
  const client = new pg.Client({ connectionString });
  await client.connect();

  try {
    await client.query(`
      DROP SCHEMA IF EXISTS drizzle CASCADE;
      DROP SCHEMA IF EXISTS public CASCADE;
      CREATE SCHEMA public;
    `);
  } finally {
    await client.end();
  }
}
