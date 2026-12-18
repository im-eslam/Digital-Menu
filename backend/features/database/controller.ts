import { Hono, type Context } from "hono";
import { handleResult } from "../../common/controller.ts";
import { DatabaseService } from "./service.ts";

export class DatabaseController {
  static routes(): Hono {
    const router = new Hono();
    router.get("/health", DatabaseController.health);
    return router;
  }

  /**
   * @name GET /api/health
   * @returns {Response} 204 - No Content
   */
  static async health(c: Context): Promise<Response> {
    const result = await DatabaseService.health();
    return handleResult(c, result);
  }
}
