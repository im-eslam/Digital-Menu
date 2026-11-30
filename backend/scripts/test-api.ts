import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import {
  CLIENT_IDS,
  DEFAULT_CLIENT_ID,
  extractSubdomain,
} from "../../clients/ids.ts";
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
    "X-Client-Id": options.clientId ?? DEFAULT_CLIENT_ID,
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

function assertErrorContract(body: unknown, expectedCode: string): void {
  const record = body as Record<string, unknown>;
  assert.equal(record.errorCode, expectedCode);
  assert.equal(typeof record.traceId, "string");
  assert.equal(record.errorMessageEn, undefined);
  assert.equal(record.errorMessageAr, undefined);
}

const [cafeA, cafeB] = CLIENT_IDS;

await applyMigrations();
await adminService.upsertAdmin(cafeA, "testadmin", "password12345");
await adminService.upsertAdmin(cafeB, "testadmin", "password12345");

// 1. Health endpoint against live Neon PostgreSQL
const health = await jsonRequest("GET", "/api/health");
assert.equal(health.status, 200);
assert.deepEqual(health.body, { status: "up", database: "up" });

// 2. Subdomain extraction edge cases (LAN IPv4, IPv6, localhost, subdomains)
assert.equal(extractSubdomain("192.168.1.5"), null);
assert.equal(extractSubdomain("192.168.1.5:5173"), null);
assert.equal(extractSubdomain("10.0.0.2:3000"), null);
assert.equal(extractSubdomain("[::1]"), null);
assert.equal(extractSubdomain("[::1]:5173"), null);
assert.equal(extractSubdomain("::1"), null);
assert.equal(extractSubdomain("localhost:5173"), null);
assert.equal(extractSubdomain("www.example.com"), null);
assert.equal(extractSubdomain("roast.localhost:5173"), "roast");
assert.equal(extractSubdomain("898.example.com"), "898");

// 3. Unknown client ID rejected with 404 CLIENT_NOT_FOUND + CORS headers preserved
const unknownClientRes = await app.request("/api/reviews", {
  method: "POST",
  headers: {
    Origin: "http://localhost:5173",
    "X-Client-Id": "nonexistent-cafe",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ message: "Hello there" }),
});
assert.equal(unknownClientRes.status, 404);
assert.equal(
  unknownClientRes.headers.get("access-control-allow-origin"),
  "http://localhost:5173"
);
assertErrorContract(await unknownClientRes.json(), "CLIENT_NOT_FOUND");

const preflightRes = await app.request("/api/reviews", {
  method: "OPTIONS",
  headers: {
    Origin: "http://localhost:5173",
    Host: "192.168.1.5:3000",
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "content-type, x-client-id",
  },
});
assert.equal(preflightRes.status, 204);
assert.equal(
  preflightRes.headers.get("access-control-allow-origin"),
  "http://localhost:5173"
);

// 3. Review validation failures return errorCode + traceId ONLY (no backend user copy)
const emptyReview = await jsonRequest("POST", "/api/reviews", {
  body: { message: "   " },
});
assert.equal(emptyReview.status, 400);
assertErrorContract(emptyReview.body, "REVIEW_MESSAGE_REQUIRED");

const shortReview = await jsonRequest("POST", "/api/reviews", {
  body: { message: "hi" },
});
assert.equal(shortReview.status, 400);
assertErrorContract(shortReview.body, "REVIEW_MESSAGE_LENGTH");

const longNameReview = await jsonRequest("POST", "/api/reviews", {
  body: { message: "Nice coffee", name: "a".repeat(81) },
});
assert.equal(longNameReview.status, 400);
assertErrorContract(longNameReview.body, "REVIEW_NAME_TOO_LONG");

const longContactReview = await jsonRequest("POST", "/api/reviews", {
  body: { message: "Nice coffee", contact: "c".repeat(121) },
});
assert.equal(longContactReview.status, 400);
assertErrorContract(longContactReview.body, "REVIEW_CONTACT_TOO_LONG");

const nullByteReview = await jsonRequest("POST", "/api/reviews", {
  body: { message: "Bad\0char" },
});
assert.equal(nullByteReview.status, 400);
assertErrorContract(nullByteReview.body, "REVIEW_INVALID_CHARACTER");

// 4. Honeypot review returns 201 { id: null } without inserting
const honey = await jsonRequest("POST", "/api/reviews", {
  body: { message: "Spam message here", website: "https://spam.invalid" },
});
assert.equal(honey.status, 201);
assert.deepEqual(honey.body, { id: null });

// 5. Create real reviews on both cafes (898 and roast)
const rA1 = await jsonRequest("POST", "/api/reviews", {
  clientId: cafeA,
  body: { message: "Amazing espresso at 898!", name: "Sara", contact: "" },
});
assert.equal(rA1.status, 201);
const idA1 = (rA1.body as { id: number }).id;
assert.equal(typeof idA1, "number");

const rA2 = await jsonRequest("POST", "/api/reviews", {
  clientId: cafeA,
  body: { message: "Great iced latte!", name: "Mona", contact: "" },
});
assert.equal(rA2.status, 201);
const idA2 = (rA2.body as { id: number }).id;

const rB = await jsonRequest("POST", "/api/reviews", {
  clientId: cafeB,
  body: { message: "Great pour-over at Roast!", name: "Omar", contact: "" },
});
assert.equal(rB.status, 201);
const idB = (rB.body as { id: number }).id;

// 6. Admin login: wrong password -> 401 code-only ErrorResponse
const badLogin = await jsonRequest("POST", "/api/admin/login", {
  clientId: cafeA,
  body: { username: "testadmin", password: "wrongpassword" },
});
assert.equal(badLogin.status, 401);
assertErrorContract(badLogin.body, "AUTH_INVALID_CREDENTIALS");

// 7. Admin login: valid credentials -> 200 + HttpOnly cookie
const okLogin = await jsonRequest("POST", "/api/admin/login", {
  clientId: cafeA,
  body: { username: "testadmin", password: "password12345" },
});
assert.equal(okLogin.status, 200);
const setCookie = okLogin.headers.get("set-cookie") ?? "";
const cookie = setCookie.split(";")[0];
assert.ok(cookie.startsWith("admin_session="));

// 8. Multi-cafe isolation: cafeA session cookie rejected on cafeB!
const crossCafe = await jsonRequest("GET", "/api/admin/me", {
  clientId: cafeB,
  cookie,
});
assert.equal(crossCafe.status, 401);
assertErrorContract(crossCafe.body, "AUTH_UNAUTHORIZED");

// 9. Admin reviews list & search: cafeA admin sees cafeA review, never cafeB review
const listA = await jsonRequest("GET", "/api/admin/reviews?q=espresso", {
  clientId: cafeA,
  cookie,
});
assert.equal(listA.status, 200);
const pageA = listA.body as { items: Array<{ id: number }> };
assert.ok(pageA.items.some((item) => item.id === idA1));
assert.ok(!pageA.items.some((item) => item.id === idB));

// 10. Admin account update (language + wrong current password -> 403)
const langUpdate = await jsonRequest("PATCH", "/api/admin/me", {
  clientId: cafeA,
  cookie,
  body: { language: "ar" },
});
assert.equal(langUpdate.status, 200);
assert.equal((langUpdate.body as { language: string }).language, "ar");

const wrongCurrent = await jsonRequest("PATCH", "/api/admin/me", {
  clientId: cafeA,
  cookie,
  body: { username: "newname", currentPassword: "bad" },
});
assert.equal(wrongCurrent.status, 403);
assertErrorContract(wrongCurrent.body, "ADMIN_WRONG_CURRENT_PASSWORD");

// 11. Invalid / INT4-overflow review IDs return 400 REVIEW_INVALID_ID (not 500 DB_ERROR)
for (const badId of ["9999999999", "1e2", "0", "-5", "abc"]) {
  const badGet = await jsonRequest("GET", `/api/admin/reviews/${badId}`, {
    clientId: cafeA,
    cookie,
  });
  assert.equal(badGet.status, 400);
  assertErrorContract(badGet.body, "REVIEW_INVALID_ID");

  const badDel = await jsonRequest("DELETE", `/api/admin/reviews/${badId}`, {
    clientId: cafeA,
    cookie,
  });
  assert.equal(badDel.status, 400);
  assertErrorContract(badDel.body, "REVIEW_INVALID_ID");
}

// 12. Single soft-delete (DELETE /api/admin/reviews/:id) + bulk soft-delete
const delOne = await jsonRequest("DELETE", `/api/admin/reviews/${idA2}`, {
  clientId: cafeA,
  cookie,
});
assert.equal(delOne.status, 204);

const delOneAgain = await jsonRequest("DELETE", `/api/admin/reviews/${idA2}`, {
  clientId: cafeA,
  cookie,
});
assert.equal(delOneAgain.status, 404);
assertErrorContract(delOneAgain.body, "REVIEW_NOT_FOUND");

const delMany = await jsonRequest("DELETE", "/api/admin/reviews", {
  clientId: cafeA,
  cookie,
  body: { ids: [idA1] },
});
assert.equal(delMany.status, 200);
assert.deepEqual(delMany.body, { deleted: 1 });

const [dbRow] = await db.select().from(reviews).where(eq(reviews.id, idA1));
assert.ok(dbRow.deletedAt instanceof Date);

const afterDel = await jsonRequest("GET", `/api/admin/reviews/${idA1}`, {
  clientId: cafeA,
  cookie,
});
assert.equal(afterDel.status, 404);
assertErrorContract(afterDel.body, "REVIEW_NOT_FOUND");

// 12. Logout -> 204, then /admin/me -> 401
const logout = await jsonRequest("POST", "/api/admin/logout", {
  clientId: cafeA,
  cookie,
});
assert.equal(logout.status, 204);

const afterLogout = await jsonRequest("GET", "/api/admin/me", {
  clientId: cafeA,
  cookie,
});
assert.equal(afterLogout.status, 401);
assertErrorContract(afterLogout.body, "AUTH_UNAUTHORIZED");

// Clean up temporary test rows
await db.delete(reviews).where(eq(reviews.id, idA1));
await db.delete(reviews).where(eq(reviews.id, idA2));
await db.delete(reviews).where(eq(reviews.id, idB));
await db.delete(adminUsers).where(eq(adminUsers.username, "testadmin"));
await pool.end();

console.log("ALL BACKEND INTEGRATION CHECKS PASSED!");
