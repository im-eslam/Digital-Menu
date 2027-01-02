import { Result } from "../../common/returns.ts";
import { DatabaseRepository } from "../../repositories/database.ts";

export class DatabaseService {
  static async health(): Promise<Result<void>> {
    await DatabaseRepository.checkConnection();
    return Result.ok();
  }
}
