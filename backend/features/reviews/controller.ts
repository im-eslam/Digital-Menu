// import { Hono } from "hono";
// import { handleResult, readJson } from "../../common/controller.ts";
// import { Result } from "../../common/results.ts";
// import { requireAdmin, type AdminVariables } from "../admin/controller.ts";
// import {
//   parseCreateReviewDto,
//   parseDeleteReviewsDto,
//   parseReviewQuery,
// } from "./dtos.ts";
// import { ReviewErrors } from "./errors.ts";
// import { reviewsService } from "./service.ts";

// const MAX_INT4 = 2_147_483_647;

// function parsePositiveIntId(raw: string): number | null {
//   if (!/^\d+$/.test(raw)) return null;
//   const id = Number(raw);
//   return Number.isInteger(id) && id >= 1 && id <= MAX_INT4 ? id : null;
// }

// export const reviewsController = new Hono<{ Variables: AdminVariables }>();

// // Public customer review submission
// reviewsController.post("/reviews", async (c) => {
//   const body = await readJson(c);
//   if (body.isFailure) return handleResult(c, body);

//   const dto = parseCreateReviewDto(body.value);
//   if (dto.isFailure) return handleResult(c, dto);

//   const result = await reviewsService.create(c.get("clientId"), dto.value);
//   return handleResult(c, result, 201);
// });

// // Admin: list & search reviews
// reviewsController.get("/admin/reviews", requireAdmin, async (c) => {
//   const query = parseReviewQuery(c.req.query());
//   if (query.isFailure) return handleResult(c, query);

//   const result = await reviewsService.getAll(c.get("clientId"), query.value);
//   return handleResult(c, result);
// });

// // Admin: single review detail
// reviewsController.get("/admin/reviews/:id", requireAdmin, async (c) => {
//   const id = parsePositiveIntId(c.req.param("id"));
//   if (id === null) {
//     return handleResult(c, Result.fail("Validation", ReviewErrors.InvalidId));
//   }

//   const result = await reviewsService.getById(c.get("clientId"), id);
//   return handleResult(c, result);
// });

// // Admin: delete single review
// reviewsController.delete("/admin/reviews/:id", requireAdmin, async (c) => {
//   const id = parsePositiveIntId(c.req.param("id"));
//   if (id === null) {
//     return handleResult(c, Result.fail("Validation", ReviewErrors.InvalidId));
//   }

//   const result = await reviewsService.deleteById(c.get("clientId"), id);
//   return handleResult(c, result);
// });

// // Admin: bulk soft-delete reviews
// reviewsController.delete("/admin/reviews", requireAdmin, async (c) => {
//   const body = await readJson(c);
//   if (body.isFailure) return handleResult(c, body);

//   const dto = parseDeleteReviewsDto(body.value);
//   if (dto.isFailure) return handleResult(c, dto);

//   const result = await reviewsService.deleteMany(
//     c.get("clientId"),
//     dto.value.ids
//   );
//   return handleResult(c, result);
// });
