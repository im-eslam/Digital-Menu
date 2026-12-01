// import { Hono } from "hono";
// import { deleteCookie, getCookie, setCookie } from "hono/cookie";
// import { createMiddleware } from "hono/factory";
// import {
//   handleResult,
//   readJson,
//   type AppVariables,
// } from "../../common/controller.ts";
// import { Result } from "../../common/results.ts";
// import { env } from "../../data/db.ts";
// import {
//   parseLoginDto,
//   parseUpdateAdminDto,
//   type AdminReadDto,
// } from "./dtos.ts";
// import { AdminErrors } from "./errors.ts";
// import { adminService, SESSION_TTL_MS } from "./service.ts";

// export type AdminVariables = AppVariables & {
//   admin: AdminReadDto;
//   sessionToken: string;
// };

// const SESSION_COOKIE = "admin_session";
// const COOKIE_OPTIONS = {
//   path: "/",
//   httpOnly: true,
//   secure: env.cookieSecure,
//   sameSite: "Lax" as const,
// };

// export const requireAdmin = createMiddleware<{ Variables: AdminVariables }>(
//   async (c, next) => {
//     const token = getCookie(c, SESSION_COOKIE);
//     if (!token) {
//       return handleResult(
//         c,
//         Result.fail("Unauthorized", AdminErrors.Unauthorized)
//       );
//     }

//     const sessionResult = await adminService.getSessionAdmin(
//       c.get("clientId"),
//       token
//     );
//     if (sessionResult.isFailure) {
//       return handleResult(c, sessionResult);
//     }

//     c.set("admin", sessionResult.value);
//     c.set("sessionToken", token);
//     await next();
//   }
// );

// export const adminController = new Hono<{ Variables: AdminVariables }>();

// adminController.post("/admin/login", async (c) => {
//   const body = await readJson(c);
//   if (body.isFailure) {
//     return handleResult(
//       c,
//       Result.fail("Unauthorized", AdminErrors.InvalidCredentials)
//     );
//   }

//   const dto = parseLoginDto(body.value);
//   if (dto.isFailure) return handleResult(c, dto);

//   const result = await adminService.login(c.get("clientId"), dto.value);
//   if (result.isFailure) return handleResult(c, result);

//   setCookie(c, SESSION_COOKIE, result.value.token, {
//     ...COOKIE_OPTIONS,
//     maxAge: SESSION_TTL_MS / 1000,
//   });

//   return handleResult(c, Result.ok(result.value.admin));
// });

// adminController.post("/admin/logout", requireAdmin, async (c) => {
//   const result = await adminService.logout(c.get("sessionToken"));
//   deleteCookie(c, SESSION_COOKIE, COOKIE_OPTIONS);
//   return handleResult(c, result);
// });

// adminController.get("/admin/me", requireAdmin, (c) => {
//   return handleResult(c, Result.ok(c.get("admin")));
// });

// adminController.patch("/admin/me", requireAdmin, async (c) => {
//   const body = await readJson(c);
//   if (body.isFailure) return handleResult(c, body);

//   const dto = parseUpdateAdminDto(body.value);
//   if (dto.isFailure) return handleResult(c, dto);

//   const result = await adminService.updateAccount(
//     c.get("clientId"),
//     c.get("admin").id,
//     c.get("sessionToken"),
//     dto.value
//   );
//   return handleResult(c, result);
// });
