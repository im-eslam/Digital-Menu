import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { jwt } from "hono/jwt";
import { handleResult } from "../../common/controller.ts";
import { GLOBAL_ERRORS } from "../../common/error.ts";
import { fail, ok, type Result } from "../../common/results.ts";
import { db } from "../../data/db.ts";
import { clients } from "../../data/schema.ts";
import { env } from "../../util/env.ts";
import {
  loginInputSchema,
  updateAdminInputSchema,
} from "./dtos/admin-write-dto.ts";
import { AdminErrors } from "./errors.ts";
import { AdminService } from "./service.ts";

type AdminEnv = {
  Variables: {
    clientSlug: string;
    clientIsActive: boolean;
    adminId: number;
    isMaster: boolean;
  };
};

const jwtVerify = jwt({ secret: env.jwtSecret, alg: "HS256" });

/**
 * Admin HTTP layer. Each handler parses input, calls one AdminService method,
 * and maps the Result to HTTP. No business rules live here.
 * Never use `this`: call AdminController.x so handlers can be passed to Hono.
 */
export class AdminController {
  static routes(): Hono<AdminEnv> {
    const router = new Hono<AdminEnv>();
    router.use("/:clientSlug/admin/*", AdminController.resolveClient);
    router.post("/:clientSlug/admin/login", AdminController.login);
    router.post("/:clientSlug/admin/logout", AdminController.logout);
    router.get(
      "/:clientSlug/admin/me",
      AdminController.requireAdmin,
      AdminController.getProfile
    );
    router.patch(
      "/:clientSlug/admin/me",
      AdminController.requireAdmin,
      AdminController.updateProfile
    );
    return router;
  }

  // ---- Middleware ----

  static readonly resolveClient = createMiddleware<AdminEnv>(
    async (c, next) => {
      const slug = c.req.param("clientSlug") ?? "";

      const [client] = await db
        .select({
          slug: clients.slug,
          isActive: clients.isActive,
        })
        .from(clients)
        .where(eq(clients.slug, slug))
        .limit(1);

      if (!client) {
        return handleResult(c, fail(GLOBAL_ERRORS.NotFound));
      }

      c.set("clientSlug", client.slug);
      c.set("clientIsActive", client.isActive);
      await next();
    }
  );

  static readonly requireAdmin = createMiddleware<AdminEnv>(async (c, next) => {
    let verified = false;
    try {
      await jwtVerify(c, async () => {
        verified = true;
      });
    } catch {
      return handleResult(c, fail(AdminErrors.Unauthorized));
    }
    if (!verified) {
      return handleResult(c, fail(AdminErrors.Unauthorized));
    }

    const rawPayload = c.get("jwtPayload");
    const payload =
      typeof rawPayload === "object" && rawPayload !== null
        ? (rawPayload as Record<string, unknown>)
        : undefined;
    const adminId = payload?.adminId;
    const tokenClientSlug = payload?.clientSlug;
    const isMaster = payload?.isMaster;
    const exp = payload?.exp;

    const validAdminId =
      typeof adminId === "number" && Number.isInteger(adminId) && adminId >= 1;
    const validExp = typeof exp === "number";
    const validTenant =
      (isMaster === true && tokenClientSlug === null) ||
      (isMaster === false &&
        typeof tokenClientSlug === "string" &&
        tokenClientSlug === c.get("clientSlug"));

    if (!validAdminId || !validExp || !validTenant) {
      return handleResult(c, fail(AdminErrors.Unauthorized));
    }

    if (!c.get("clientIsActive") && !isMaster) {
      return handleResult(c, fail(AdminErrors.ClientInactive));
    }

    c.set("adminId", adminId);
    c.set("isMaster", isMaster);
    await next();
  });

  // ---- Handlers ----

  static async login(c: Context<AdminEnv>): Promise<Response> {
    const body = await AdminController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = loginInputSchema.safeParse(body.value);
    if (!parsed.success) {
      return handleResult(c, fail(AdminErrors.InvalidInput));
    }

    const result = await AdminService.login(
      c.get("clientSlug"),
      c.get("clientIsActive"),
      parsed.data
    );
    return handleResult(c, result);
  }

  static logout(c: Context<AdminEnv>): Response {
    return handleResult(c, ok());
  }

  static async getProfile(c: Context<AdminEnv>): Promise<Response> {
    const scope = c.get("isMaster") ? null : c.get("clientSlug");
    const result = await AdminService.getProfile(scope, c.get("adminId"));
    return handleResult(c, result);
  }

  static async updateProfile(c: Context<AdminEnv>): Promise<Response> {
    const body = await AdminController.readJsonBody(c);
    if (!body.isSuccess) {
      return handleResult(c, body);
    }

    const parsed = updateAdminInputSchema.safeParse(body.value);
    if (!parsed.success) {
      return handleResult(c, fail(AdminErrors.InvalidInput));
    }

    const scope = c.get("isMaster") ? null : c.get("clientSlug");
    const result = await AdminService.updateProfile(
      scope,
      c.get("adminId"),
      parsed.data
    );
    return handleResult(c, result);
  }

  // ---- Private helpers ----

  private static async readJsonBody(c: Context): Promise<Result<unknown>> {
    try {
      const body: unknown = await c.req.json();
      return ok(body);
    } catch {
      return fail(AdminErrors.InvalidInput);
    }
  }
}
