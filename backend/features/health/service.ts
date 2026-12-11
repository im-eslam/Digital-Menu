import { sql } from "drizzle-orm";
import { ok, type Result } from "../../common/result.ts";
import { db } from "../../lib/db.ts";

export class HealthService {
  static async check(): Promise<Result> {
    await db.execute(sql`select 1`);
    return ok();
  }
}
