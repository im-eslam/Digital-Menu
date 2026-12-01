// import { Hono } from "hono";
// import { handleResult, type AppVariables } from "../../common/controller.ts";
// import { healthService } from "./service.ts";

// export const healthController = new Hono<{ Variables: AppVariables }>();

// healthController.get("/health", async (c) => {
//   const result = await healthService.check();
//   return handleResult(c, result);
// });
