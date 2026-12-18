import { Result } from "../../common/return.ts";
import { checkConnection } from "../../repositories/database.ts";

export class DatabaseService {
  static async health(): Promise<Result> {
    await checkConnection();
    return Result.ok();
  }
}
