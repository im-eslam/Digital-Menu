import { sql } from "drizzle-orm";
import { ok, type Result } from "../../common/results.ts";
import { db } from "../../data/db.ts";

export class HealthService {
  static async check(): Promise<Result> {
    await db.execute(sql`select 1`);
    return ok();
  }
}
