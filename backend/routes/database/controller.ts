import { Hono, type Context } from "hono";
import { handleResult } from "../../common/http.ts";
import { DatabaseService } from "./service.ts";

export class DatabaseController {
  static routes(): Hono {
    const router = new Hono();

    /**
     * @name GET /api/health
     * @returns {Response} 204 - No Content
     */
    router.get("/health", DatabaseController.health);

    return router;
  }

  static async health(c: Context): Promise<Response> {
    const result = await DatabaseService.health();
    return handleResult(c, result);
  }
}
