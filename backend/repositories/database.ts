import { sql } from "drizzle-orm";
import { db } from "../lib/db.ts";

export class DatabaseRepository {
  static async checkConnection(): Promise<void> {
    await db.execute(sql`select 1`);
  }

  static async resetSchema(): Promise<void> {
    await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    await db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
    await db.execute(sql`CREATE SCHEMA public`);
  }
}
