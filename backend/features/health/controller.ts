import { Hono, type Context } from "hono";
import { handleResult } from "../../common/controller.ts";
import { HealthService } from "./service.ts";

/**
 * @module HealthController
 * @returns {Response} 404 - { errorCode: "NOT_FOUND" }
 * @returns {Response} 500 - { errorCode: "SERVER_ERROR" }
 */
export class HealthController {
  static routes(): Hono {
    const router = new Hono();
    router.get("/health", HealthController.check);
    return router;
  }

  /**
   * @name GET /api/health
   * @returns {Response} 204 - No Content
   */
  static async check(c: Context): Promise<Response> {
    const result = await HealthService.check();
    return handleResult(c, result);
  }
}
