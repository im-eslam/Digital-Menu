import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { app } from "../app.ts";
import { db, pool } from "../data/db.ts";
import { adminUsers, reviews } from "../data/schema.ts";
import { adminService } from "../features/admin/service.ts";
import { applyMigrations } from "./migrate.ts";

async function jsonRequest(
  method: string,
  path: string,
  options: { clientId?: string; cookie?: string; body?: unknown } = {}
): Promise<{ status: number; headers: Headers; body: unknown }> {
  const headers: Record<string, string> = {
    "X-Client-Id": options.clientId ?? "898",
  };
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await app.request(path, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const body = res.status === 204 ? null : await res.json();
  return { status: res.status, headers: res.headers, body };
}

await applyMigrations();
await adminService.upsertAdmin("898", "testadmin", "password12345");
await adminService.upsertAdmin("roast", "testadmin", "password12345");

// 1. Health endpoint
const health = await jsonRequest("GET", "/api/health");
assert.equal(health.status, 200);
assert.deepEqual(health.body, { status: "up", database: "up" });

// 2. Customer review validation failure returns bilingual ErrorResponse
const badReview = await jsonRequest("POST", "/api/reviews", {
  body: { message: "hi" },
});
assert.equal(badReview.status, 400);
const badBody = badReview.body as Record<string, unknown>;
assert.equal(badBody.errorCode, "REVIEW_MESSAGE_LENGTH");
assert.equal(typeof badBody.errorMessageEn, "string");
assert.equal(typeof badBody.errorMessageAr, "string");
assert.equal(typeof badBody.traceId, "string");

// 3. Honeypot review returns 201 { id: null } without inserting
const honey = await jsonRequest("POST", "/api/reviews", {
  body: { message: "Spam message here", website: "https://spam.invalid" },
});
assert.equal(honey.status, 201);
assert.deepEqual(honey.body, { id: null });

// 4. Create real reviews on both cafes (898 and roast)
const r898 = await jsonRequest("POST", "/api/reviews", {
  clientId: "898",
  body: { message: "Amazing espresso at 898!", name: "Sara", contact: "" },
});
assert.equal(r898.status, 201);
const id898 = (r898.body as { id: number }).id;
assert.equal(typeof id898, "number");

const rRoast = await jsonRequest("POST", "/api/reviews", {
  clientId: "roast",
  body: { message: "Great pour-over at Roast!", name: "Omar", contact: "" },
});
assert.equal(rRoast.status, 201);
const idRoast = (rRoast.body as { id: number }).id;

// 5. Admin login: wrong password -> 401 bilingual ErrorResponse
const badLogin = await jsonRequest("POST", "/api/admin/login", {
  clientId: "898",
  body: { username: "testadmin", password: "wrongpassword" },
});
assert.equal(badLogin.status, 401);
assert.equal(
  (badLogin.body as Record<string, unknown>).errorCode,
  "AUTH_INVALID_CREDENTIALS"
);

// 6. Admin login: valid credentials -> 200 + HttpOnly cookie
const okLogin = await jsonRequest("POST", "/api/admin/login", {
  clientId: "898",
  body: { username: "testadmin", password: "password12345" },
});
assert.equal(okLogin.status, 200);
const setCookie = okLogin.headers.get("set-cookie") ?? "";
const cookie = setCookie.split(";")[0];
assert.ok(cookie.startsWith("admin_session="));

// 7. Multi-cafe isolation: 898 session cookie rejected on roast!
const crossCafe = await jsonRequest("GET", "/api/admin/me", {
  clientId: "roast",
  cookie,
});
assert.equal(crossCafe.status, 401);

// 8. Admin reviews list & search: 898 admin sees 898 review, never roast review
const list898 = await jsonRequest("GET", "/api/admin/reviews?q=espresso", {
  clientId: "898",
  cookie,
});
assert.equal(list898.status, 200);
const page898 = list898.body as { items: Array<{ id: number }> };
assert.ok(page898.items.some((item) => item.id === id898));
assert.ok(!page898.items.some((item) => item.id === idRoast));

// 9. Admin account update (language + wrong current password -> 403)
const langUpdate = await jsonRequest("PATCH", "/api/admin/me", {
  clientId: "898",
  cookie,
  body: { language: "ar" },
});
assert.equal(langUpdate.status, 200);
assert.equal((langUpdate.body as { language: string }).language, "ar");

const wrongCurrent = await jsonRequest("PATCH", "/api/admin/me", {
  clientId: "898",
  cookie,
  body: { username: "newname", currentPassword: "bad" },
});
assert.equal(wrongCurrent.status, 403);

// 10. Soft-delete sets deleted_at in Postgres and hides from active list
const delRes = await jsonRequest("DELETE", "/api/admin/reviews", {
  clientId: "898",
  cookie,
  body: { ids: [id898] },
});
assert.equal(delRes.status, 200);
assert.deepEqual(delRes.body, { deleted: 1 });

const [dbRow] = await db.select().from(reviews).where(eq(reviews.id, id898));
assert.ok(dbRow.deletedAt instanceof Date);

const afterDel = await jsonRequest("GET", `/api/admin/reviews/${id898}`, {
  clientId: "898",
  cookie,
});
assert.equal(afterDel.status, 404);

// 11. Logout -> 204, then /admin/me -> 401
const logout = await jsonRequest("POST", "/api/admin/logout", {
  clientId: "898",
  cookie,
});
assert.equal(logout.status, 204);

const afterLogout = await jsonRequest("GET", "/api/admin/me", {
  clientId: "898",
  cookie,
});
assert.equal(afterLogout.status, 401);

// Clean up temporary test rows
await db.delete(reviews).where(eq(reviews.id, id898));
await db.delete(reviews).where(eq(reviews.id, idRoast));
await db.delete(adminUsers).where(eq(adminUsers.username, "testadmin"));
await pool.end();

console.log("ALL 11 BACKEND INTEGRATION CHECKS PASSED!");
