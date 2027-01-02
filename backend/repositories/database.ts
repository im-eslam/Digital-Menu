import { sql } from "drizzle-orm";
import { db, type DbExecutor } from "../lib/db.ts";

export class DatabaseRepository {
  static async checkConnection(executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`select 1`);
  }

  static async resetSchema(executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    await executor.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
    await executor.execute(sql`CREATE SCHEMA public`);
  }
}
