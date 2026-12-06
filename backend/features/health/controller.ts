import { Hono, type Context } from "hono";
import { handleResult } from "../../common/controller.ts";
import { HealthService } from "./service.ts";

/**
 * @module AdminController
 * @returns {Response} 404 - { errorCode: "GLOBAL_NOT_FOUND" }
 * @returns {Response} 413 - { errorCode: "GLOBAL_PAYLOAD_TOO_LARGE" }
 * @returns {Response} 500 - { errorCode: "GLOBAL_SERVER_ERROR" }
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
