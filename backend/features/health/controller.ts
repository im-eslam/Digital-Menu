import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { timeout } from "hono/timeout";
import { handleResult } from "../../common/controller.ts";
import { fail } from "../../common/results.ts";
import { HealthErrors } from "./errors.ts";
import { HealthService } from "./service.ts";

const HEALTH_CHECK_TIMEOUT_MS = 10_000;
const HEALTH_TIMEOUT_MESSAGE = "HEALTH_CHECK_TIMEOUT";

/**
 * @module HealthController
 * @returns {Response} 404 - { errorCode: "NOT_FOUND" }
 * @returns {Response} 500 - { errorCode: "SERVER_ERROR" }
 */
export class HealthController {
  static routes(): Hono {
    const router = new Hono();
    router.onError((error, c) => {
      if (
        error instanceof HTTPException &&
        error.message === HEALTH_TIMEOUT_MESSAGE
      ) {
        return handleResult(c, fail(HealthErrors.DatabaseTimeout, error));
      }
      throw error;
    });
    router.get(
      "/health",
      timeout(
        HEALTH_CHECK_TIMEOUT_MS,
        () => new HTTPException(503, { message: HEALTH_TIMEOUT_MESSAGE })
      ),
      HealthController.check
    );
    return router;
  }

  /**
   * @name GET /api/health
   * @returns {Response} 204 - No Content
   * @returns {Response} 503 - { errorCode: "DATABASE_TIMEOUT" }
   */
  static async check(c: Context): Promise<Response> {
    const result = await HealthService.check();
    return handleResult(c, result);
  }
}
