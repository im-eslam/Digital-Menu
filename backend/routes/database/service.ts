import { ok, type Result } from "../../common/result.ts";
import { checkConnection } from "../../repositories/database.ts";

export class DatabaseService {
  static async health(): Promise<Result> {
    await checkConnection();
    return ok();
  }
}
