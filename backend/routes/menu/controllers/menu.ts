import { Hono, type Context, type Env } from "hono";
import { etag, RETAINED_304_HEADERS } from "hono/etag";
import { handleResult } from "../../../common/http.ts";
import { MenuService } from "../services/menu.ts";

type PublicMenuContext = Context<Env, "/:clientPath/menu">;

const MENU_ETAG_HEADERS = [
  ...RETAINED_304_HEADERS,
  "access-control-allow-origin",
  "access-control-allow-credentials",
  "access-control-expose-headers",
];

export class MenuReadController {
  static routes(): Hono {
    const router = new Hono();

    /**
     * @name GET /api/:clientPath/menu
     * @returns {Response} 200 - MenuDto
     * @returns {Response} 304 - Not Modified
     * @returns {Response} 403 - { errorCode: "CLIENT_INACTIVE" }
     * @returns {Response} 404 - { errorCode: "CLIENT_NOT_FOUND" | "MENU_NOT_FOUND" }
     */
    router.get(
      "/:clientPath/menu",
      etag({ weak: true, retainedHeaders: MENU_ETAG_HEADERS }),
      MenuReadController.get
    );

    return router;
  }

  static async get(c: PublicMenuContext): Promise<Response> {
    const result = await MenuService.get(c.req.param("clientPath"));
    if (result.isSuccess) {
      c.header("Cache-Control", "no-cache");
    }
    return handleResult(c, result);
  }
}
