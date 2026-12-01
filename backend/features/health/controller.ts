import { Hono } from "hono";
import { handleResult } from "../../common/controller.ts";
import { healthService } from "./service.ts";

/**
 * @module HealthController
 * @returns {Response} 500 - { errorCode: "SERVER_ERROR" }
 * @returns {Response} 501 - { errorCode: "HTTP_ERROR" }
 * @returns {Response} 404 - { errorCode: "NOT_FOUND" }
 */
export const healthController = new Hono();

/**
 * @name GET /api/health
 * @returns {Response} 204 - No Content
 */
healthController.get("/health", async (c) => {
  const result = await healthService.check();
  return handleResult(c, result);
});
