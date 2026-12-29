# Phase A - Core Code

## A.1 — `common/` — the mini framework

`common/` is the layer every route and service is built on. It has one job split into four parts: carry success/failure between modules, name the vocabulary they use, translate that into HTTP, and translate Zod into that same vocabulary.

### 1. `types/` — vocabulary

- **`error-category.ts`** — `ErrorCategory`, the closed set of error kinds (`Validation`, `Unauthorized`, `Forbidden`, `NotFound`, `Conflict`, `PayloadTooLarge`, `TooManyRequests`, `InternalServerError`). Shared between `returns.ts` (types `AppError.type`) and `http.ts` (indexes `HTTP_ERROR_STATUS`). Lives on its own because it's vocabulary, not logic — two files depend on it independently.
- **`global-errors.ts`** — `GLOBAL_ERRORS`, concrete `AppError` values not tied to any one feature (404, 413, 429, 500), used by the global not-found handler, body-size limit, rate limiter, and `app.onError`. `satisfies Record<string, AppError>` means it fails to compile if a value stops matching the `AppError` shape.

### 2. `returns.ts` — the in-app language

Defines how success and failure move between modules, with no knowledge of HTTP:

- `AppError` — `{ type: ErrorCategory; code: string }`. `type` is the category that gets translated to a status code later, in `http.ts`; `code` is the opaque string the response body exposes.
- `Result<Value>` — the return type for anything eventually exposed to the web. A success carries `value`; a failure carries an `AppError` plus an optional `cause` (used for logging only, never returned to the client).
- `Outcome<Value, Reason>` — the general form, for failures that aren't an `AppError`. `Result<T>` is `Outcome<T, AppError>` specialized.
- `Result.ok()` / `Result.fail()` and `Outcome.ok()` / `Outcome.fail()` are the only way to construct either type; both support a no-value `ok()` call for the void-success case.

This is the highest-risk file in `common/` — every service's return type depends on it, so a small edit here has the largest blast radius in the backend. This isn't theoretical: a Prettier formatting fix to this exact file once broke the `code:check` pipeline. Treat any change here as a change to a contract the whole backend relies on, not a local edit.

### 3. `validation.ts` — Zod translation

One function, `parseInput(schema, value, fieldErrorMap, fallback)`. Runs `schema.safeParse`; on success returns `Result.ok(parsed.data)`. On failure, takes the _first_ Zod issue only, looks up `fieldErrorMap[field][issueCode]` for a feature-specific `AppError`, and falls back to the caller's `fallback` if no mapping exists. `FieldErrorMap` (`Record<field, Record<issueCode, AppError>>`) is defined here and built per-feature by each caller — this file never grows as features are added.

### 4. `http.ts` — HTTP translation

The single point where HTTP enters and leaves the app, and the single point of logging.

- **`handleResult(c, result)`** — maps a `Result` to a `Response`. Failure → `HTTP_ERROR_STATUS` (the one exhaustive `ErrorCategory → status code` map) plus `{ errorCode }` in the body. Success with no value → `204`. Success with a value → `200` with the value as JSON.
- **`logError(...)`** — logs every failure: `errorCode`, `statusCode`, `method`, `path`, `requestId`, and `cause` unconditionally. `statusCode >= 500` logs at `error`; otherwise `warn`.
- **`readJsonBody(c, invalidInputError)`** — wraps `c.req.json()`, converting a parse failure into a `Result.fail` using a caller-supplied `AppError`.

### Dependency direction

```
types/error-category.ts, types/global-errors.ts   (vocabulary)
                ↓
            returns.ts                              (the language — depends only on error-category.ts)
                ↓                    ↓
            http.ts              validation.ts       (translators — never import each other)
```

`returns.ts` must never import from `http.ts` or `validation.ts`. Not enforced by tooling — holds by convention, which is why it's stated here explicitly.

## A.2 — `lib/` — shared utilities

`lib/` holds functionality that doesn't belong to a single feature — used by one feature today but not logically tied to it, and often reused elsewhere (scripts, other features). Grouped by **functionality, not domain/feature** — e.g. if it grows, a grouping like "storage" or "auth-crypto" is correct, a grouping like "users" or "orders" is not, since that would reintroduce the coupling `lib/` exists to avoid.

Currently flat (`password.ts`, `token.ts`, `r2.ts`, `db.ts`, `env.ts`, `logger.ts`) — correct for the current file count. Each file has one clearly distinct concern; grouping now would mean guessing at a taxonomy before there's evidence for one. Revisit only once two or more files share a real sub-concern.

### Rules every file in `lib/` follows

1. **No logging.** `lib/` functions don't import or call `logger`. Logging is the caller's responsibility — a `lib/` function fails or returns, and whatever called it decides whether/how that's logged. The one exception is `db.ts`'s connection-pool error handler (see below) — a background event with no caller to hand the error to, not a function failure, so there's no "caller hierarchy" for it to bubble up through.
2. **`Outcome`, not `Result` — and only when a failure is worth surfacing explicitly.** `lib/` has no concept of HTTP, so it never returns `Result` (that's `common/`'s HTTP-facing type). Most `lib/` functions don't return `Outcome` either: a wrong password is just `false`, a missing storage object is just `null`. `Outcome` is reserved for cases where the caller genuinely needs to branch on _why_ something failed — e.g. `token.ts`'s `authenticateToken` distinguishes `missing_token` / `expired` / `invalid` because the HTTP layer maps each to different handling.

### What's in here today

- **`password.ts`** — hashing and verifying passwords (`bcryptjs`, `COST_ROUNDS = 10`), exporting `isPasswordTruncated` (wraps `truncates()` for bcrypt's 72-UTF-8-byte limit) and a timing-safe `DUMMY_HASH` comparison when no stored hash exists, to avoid leaking "user doesn't exist" via response time.
- **`token.ts`** — HS256 JWT issuing (`iat` + 2h `exp`) and verification (`hono/jwt`). `authenticateToken` returns `Outcome<TokenPayload, TokenFailureReason>` (`missing_token` / `expired` / `invalid`) — enforcing `iat`, `exp`, non-empty/nullable `clientId`, and PG `int32`-bounded `userId` while stripping raw JWT strings out of Hono's thrown error messages so bearer tokens never leak into logs.
- **`r2.ts`** — object storage (Cloudflare R2 via S3-compatible SDK): upload, get, head, list, delete, delete-by-prefix. Not-found is `null`, not `Outcome` — expected absence, not a failure worth naming.
- **`db.ts`** — the Postgres connection pool and Drizzle client. Exports `db`, `DbTransaction`, `DbExecutor`.
- **`env.ts`** — parses and validates `process.env` once at startup via Zod; throws synchronously on invalid config (this is the one place throwing is correct — there's no caller yet to return an `Outcome` to, and no request in flight to log against).
- **`logger.ts`** — the `pino` logger itself, with secret-field redaction. Infrastructure, not a `lib/` consumer — the two rules above describe how other `lib/` files relate to this one, not a rule this file follows itself.

### Known deviation

`db.ts`'s `pool.on("error", ...)` logs directly, the one exception to rule 1 above. Deliberate: pool errors are asynchronous driver-level events, not something raised inside a function call that a caller is awaiting — there's nothing to bubble the failure up to.

## A.3 — `middleware/` — request pipeline

`middleware/` is distinct from `lib/`: these functions are wired directly into Hono's request pipeline (`app.use(...)`, or per-route in a controller's `routes()`), know about `Context`, and are allowed to use `Result` / `handleResult` / `GLOBAL_ERRORS` because they're HTTP-facing by definition — unlike `lib/`, which stays ignorant of HTTP entirely.

### `body-limit.ts`

A thin factory wrapping Hono's built-in `bodyLimit`:

```ts
export function limitBody(maxSize: number): MiddlewareHandler {
  return bodyLimit({
    maxSize,
    onError: (c) => handleResult(c, Result.fail(GLOBAL_ERRORS.PayloadTooLarge)),
  });
}
```

No internal state, no per-route override logic — it just turns a size limit into a middleware that responds via the app's normal error shape on overflow.

**Why there's no override mechanism inside this file:** stacking two `limitBody(...)` middlewares on the same request does not produce an "override." Hono runs middleware in registration order, and middleware that rejects a request (via `onError`) never calls `next()` — so a stricter, earlier `limitBody` always wins over a looser, later one; the later one never even runs. An override has to happen at the routing layer, not inside this function.

**How overrides are actually done, in `app.ts`:** the global default is applied to `/api/*`, with specific routes that need a larger limit excluded via `hono/combine`'s `except(...)`:

```ts
app.use(
  "/api/*",
  except(
    [
      "/api/:clientPath/admin/menu/products/:id/image",
      "/api/:clientPath/admin/menu/popup/image",
    ],
    limitBody(1 * 1024 * 1024)
  )
);
```

Each excluded route then declares its own, larger `limitBody(...)` directly in its own route registration (same pattern as `rateLimit({...})` being applied per-route) — so every request passes through exactly one `limitBody` check: the global default, or that route's own, never both.

**Rule going forward:** any new route needing a non-default body limit must be added to this `except(...)` list in `app.ts` _and_ given its own `limitBody(...)` at its route registration. Adding only one half silently breaks it — leaving it out of `except` means the route is still rejected by the global 1MB limit before its own, larger `limitBody` ever runs; adding it to `except` without a route-level `limitBody` means that route has no body limit at all.

### `rate-limiter.ts`

```ts
export function rateLimit(options: {
  windowMs: number;
  limit: number;
}): MiddlewareHandler {
  return rateLimiter({
    ...options,
    standardHeaders: "draft-7",
    keyGenerator: clientIp,
    handler: async (c, _next, limiterOptions) =>
      handleResult(
        c,
        Result.fail(
          GLOBAL_ERRORS.TooManyRequests,
          `rate limit hit by ${await limiterOptions.keyGenerator(c)}`
        )
      ),
  });
}
```

Applied per-route (e.g. `router.post("/:clientPath/admin/login", rateLimit({ windowMs: ..., limit: ... }), AuthController.login)`), not globally — each route that needs rate limiting declares its own window and limit.

- **`clientIp(c)`** — the key a client is bucketed by. Prefers `x-forwarded-for` (last entry, trimmed) only when `env.trustProxy` is set; otherwise falls back to the raw connection's remote address via `getConnInfo`; `"unknown"` if neither is available. This is intentionally more careful than the library's own basic docs example (`c.req.header("x-forwarded-for") ?? ""`), which the library's own docs warn against using blindly since multiple clients can share an IP (NAT, corporate networks, VPNs).
- **`handler`** reads the key via `limiterOptions.keyGenerator(c)` (the library's own config, passed in as the handler's third argument) rather than recomputing it — so the log line can never drift out of sync with whatever `keyGenerator` is actually configured to do.
- **Store:** uses the library's default in-memory store. This means rate-limit counters are per-process — if this ever runs as more than one instance/process behind a load balancer, each instance tracks its own count independently, effectively multiplying the real limit by the number of instances. Revisit with the library's `RedisStore` if/when this moves to multi-instance deployment.

### What's not in `middleware/` and why

Validation, auth-token checks, and anything feature-specific stay in their own feature's controller/routes — `middleware/` only holds cross-cutting concerns applied broadly across routes (body size, rate limiting), not anything tied to a single feature's domain logic.

## A.4 — Root files — `app.ts` and `server.ts`

### `app.ts` — the app, assembled

Builds the Hono app and wires every cross-cutting concern around the feature controllers, in registration order (order matters: Hono runs middleware in the order it's registered, and a middleware that rejects a request never reaches anything registered after it).

1. **`requestId()`, `secureHeaders()`** — on `*`, every request, including any outside `/api`.
2. **`cors(...)`** — scoped to `/api/*`. Registered _before_ the body-limit middleware deliberately: CORS headers must be attached even to a rejected (e.g. 413) response, and a CORS preflight (`OPTIONS`) request has no body to check in the first place.
3. **`except([...], limitBody(1MB))`** — the global body-size default on `/api/*`, excluding routes that need a larger limit:

   ```ts
   app.use(
     "/api/*",
     except(
       [
         "/api/:clientPath/admin/menu/products/:id/image",
         "/api/:clientPath/admin/menu/popup/image",
       ],
       limitBody(1 * 1024 * 1024)
     )
   );
   ```

   Each excluded route must declare its own, larger `limitBody(...)` directly at its own route registration — see `middleware/body-limit.ts`'s section for why stacking two `limitBody` checks does not "override" (the stricter one always runs first and wins).

4. **`compress()`** — applied individually to specific large-listing `GET` endpoints, not broadly, so small or non-`GET` responses on the same prefix aren't compressed for no benefit:

   ```ts
   app.use("/api/:clientPath/admin/reviews", compress());
   app.use("/api/:clientPath/menu", compress());
   app.use("/api/:clientPath/admin/menu/products", compress());
   ```

   A path here with no trailing `/*` matches only that exact path, not anything nested under it — confirmed correct for all three lines against the actual route definitions in each controller.

5. **`app.route("/api", ...)`** — one line per feature controller. `DatabaseController` is registered first because it owns DB health/management concerns, not because of path overlap with the other controllers (there is none).
6. **`app.notFound(...)` / `app.onError(...)`** — the two global fallbacks, both going through the same `handleResult` / `Result.fail` / `GLOBAL_ERRORS` path every feature route uses, so an unmatched route or an uncaught exception produces the same response shape as any other error.

**Rule for adding a route that needs a non-default body limit:** it must be added to the `except` list here _and_ given its own `limitBody(...)` at its route registration. Doing only one half breaks it silently — see `middleware/`'s section.

**Rule for adding a new large-listing endpoint:** add it to the `compress()` list here explicitly, by its exact path, rather than reaching for a prefix wildcard — a wildcard would also compress small single-item `GET`, `PATCH`, `POST`, and `204` responses on the same prefix.

### `server.ts` — process entry point

Starts the Node server via `@hono/node-server`'s `serve({ fetch: app.fetch, port: env.port }, ...)`, logging the bound port on startup. Graceful shutdown is wired to both `SIGINT` and `SIGTERM` (guarded against duplicate signals), calling `server.close(...)`, draining the PostgreSQL pool via `db.$client.end()`, and exiting `1` if either close errors or `0` otherwise.

No forced-timeout fallback today — if `server.close`'s callback never fires (e.g. a connection that never drains), shutdown waits indefinitely. Not a defect, just an open-ended wait worth knowing about; a `setTimeout(() => process.exit(1), N)` alongside `server.close()` would cap it if that ever becomes a problem in practice.

#

---

# Phase B - Database Modeling

`models/` defines the PostgreSQL schema via Drizzle ORM across 14 flat files: 3 tenant/auth/review tables (`clients.ts`, `users.ts`, `reviews.ts`) and 11 `menu-*` tables (`menu-config.ts`, `menu-categories.ts`, `menu-addons.ts`, `menu-products.ts`, `menu-product-prices.ts`, `menu-product-addons.ts`, `menu-product-related.ts`, `menu-popups.ts`, `menu-signatures.ts`, `menu-pairings.ts`, `menu-pairing-items.ts`).

The guiding principle for what belongs in the database: **only store data that is operationally managed, frequently edited, or structurally relational.** Static client-facing landing data (social links, working hours, branch addresses) is deliberately kept out of the schema — a `client_info` table was prototyped during review and intentionally cut to avoid over-engineering rarely edited presentation data.

## B.1 — Schema-wide rules and conventions

Every file in `models/` follows the same set of rules so the schema is valid and self-enforcing on its own, independent of any application code.

### 1. What lives in a model file (and what doesn't)

- **A model describes only what a stored row _is_:** the `pgTable(...)` definition, its field-shape `*_LIMITS` / enum constants, and `export type Row = typeof table.$inferSelect`.
- **Operations stay outside `models/`:** create/update input shapes (`$inferInsert`-derived) and query/endpoint limits (`search`, `paging`, `bulkDelete`) belong with the layer performing those operations, never in the model file.

### 2. DB constraints are the last line of defense

Keep `.notNull()`, `.default(...)`, `.defaultNow()`, and `CHECK` constraints in the schema rather than delegating them solely to request validation — scripts, migrations, and direct writes bypass HTTP routes. Request validation may be stricter than the DB (e.g., URL format checks or multi-row rules), never more permissive.

### 3. Limits, `CHECK` constraints, and Drizzle/Postgres rules

- **Required text fields:** State `min` and `max` in `*_LIMITS` and enforce them at the DB level from that const via `sql.raw(...)` — either with a `*_min_length` check (`length(trim(...)) >= min`), a derived `*_pattern` check that already implies the floor (`clients.id`, `clients.path`, `users.username`), or a derived `IN (...)` check (`users.language`).
- **Optional text fields:**
  - Empty-string defaults (`reviews.name/contact`, `menu_products.descriptionEn/Ar`) omit `min` and have no min-length check.
  - Nullable optional fields (`menu_products.image`, `menu_product_prices.nameEn/Ar`, `menu_popups.image/targetUrl`) omit `min` from `*_LIMITS` so the const doesn't read as required, and enforce non-blank-when-non-null via `> 0`.
- **Numeric invariants:** Domain bounds (`price >= 0`, `0 <= discount <= price`, `sort_order >= 0`, `delay_seconds >= 0`, `quantity >= 1`) live directly in `check(...)` rather than `*_LIMITS`. Pure link tables with no text columns (`product-addons`, `product-related`, `signatures`, `pairing-items`) export no `*_LIMITS`.

**Drizzle / Postgres traps (rules going forward):**

1. **No bare JS interpolations in `check(...)`:** `` sql`${NUM}` `` compiles to a `$1` bind parameter, which Postgres rejects in DDL (`42P02`). Always inline constants with `${sql.raw(String(...))}` or `${sql.raw(pattern.source)}`.
2. **POSIX regex caveat:** Postgres `~` uses POSIX regex, not JS regex, and patterns spliced into `'${sql.raw(pattern.source)}'` must not contain `'`.
3. **No subqueries in `CHECK` constraints:** Postgres forbids subqueries in `CHECK` (`0A000`); multi-row invariants stay outside the DB schema.
4. **Drizzle `enum` is TypeScript-only:** `varchar(..., { enum: CONST })` narrows TypeScript types but emits a plain `varchar` in SQL. Always pair it with a derived `IN (${sql.raw(CONST.map((v) => `'${v}'`).join(", "))})` `CHECK` constraint (`users.language`, `menu_products.badge`).
5. **3-valued `NULL` logic in `CHECK`:** Postgres passes a `CHECK` that evaluates to `TRUE` _or_ `NULL` (only `FALSE` fails). Nullable pair checks must explicitly assert `IS NOT NULL` before calling functions like `length(trim(...))` (see `ck_menu_product_prices_name`).

### 4. Primary keys and `(t) => [...]` ordering

- **Primary keys:** `clients` uses a manually assigned `varchar(50)` `id` PK. All other 13 tables — including both 1:1 tables (`menu_config` and `menu_popups`) — use a separate identity surrogate PK (`integer("id").primaryKey().generatedAlwaysAsIdentity()`), uniformly enforcing the rule never to reuse an FK as PK so cardinality can change later without a PK migration.
- **Canonical `(t) => [...]` order across all 14 tables:**
  ```
  foreignKey  →  check  →  unique  →  uniqueIndex  →  index
  ```
  Single-column FKs are inlined via `.references(...)` on the column; multi-column (composite) FKs must live in `(t) => [...]` via `foreignKey(...)` because Drizzle and SQL cannot inline multi-column FKs.

### 5. Cross-tenant integrity via composite foreign keys

Every menu child table carries `configId` and references every tenant-scoped parent via a composite FK `(configId, parentId) → parent(configId, id)`, making cross-tenant references impossible at the database level across the entire menu schema.

- **Rule going forward:** Parent targets of composite FKs must use `unique("uq_...").on(t.configId, t.id)` — **not** `uniqueIndex(...)` — because Drizzle Kit emits `CREATE UNIQUE INDEX` _after_ `ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY`, which breaks migrations.
- **Nullable composite FK (`menu_products.categoryId`):** Because `config_id` is `NOT NULL` and Drizzle `0.45.4` does not support Postgres 15+'s column-scoped `ON DELETE SET NULL ("category_id")`, `fk_menu_products_category` uses `onDelete: "no action"`. Deleting a category requires clearing `category_id = NULL` on its products first inside the same transaction.

### 6. `sortOrder` & bilingual conventions

- **`sortOrder` (`integer`, `notNull`, `default 0`, `>= 0`):** Present only on standalone ordered sections (`menu_categories`, `menu_products`, `menu_signatures`, `menu_pairings`) and attachment-ordered children (`menu_product_prices`, `menu_product_addons`, `menu_product_related`, `menu_pairing_items`). Omitted on reusable lookup catalogs with no standalone ordered view (`menu_addons`) and 1:1 singletons (`menu_config`, `menu_popups`).
- **Fixed bilingual columns (`nameEn`/`nameAr`):** Intentionally fixed to English + Arabic across all 5 named menu tables (no third language planned).

### 7. Deliberately excluded from `models/`

- `client_info` (working hours, social links, branch addresses) — cut; kept in frontend code.
- Payment links / payment provider fields — out of scope (high tamper surface).
- Subcategories (`parentCategoryId`), category/addon images, multi-branch tenant hierarchy, allergens/dietary tags, loyalty, and analytics — deferred until required by an actual client.

## B.2 — Tenant, auth, and review tables

`clients.ts`, `users.ts`, and `reviews.ts`. Deleting a `clients` row cascades through `users`, `reviews`, and `menu_config` (which cascades through all 10 menu child tables).

### `clients.ts` (`clients`)

The tenant root.

- **`id` vs. `path`:** `id` (`varchar(50)` PK) is the immutable FK target referenced by every other domain; `path` (`varchar(50)`, unique via `ix_clients_path`) is the public URL slug, independently renamable without cascading FK updates.
- **Limits & checks:** `CLIENT_LIMITS` sets `id` and `path` to `{ min: 1, max: 50, pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/ }` (safe URL segments and case-insensitive subdomain labels; `min` simplified from `2` to `1` since the regex already requires at least one alphanumeric character). `ck_clients_id_pattern` and `ck_clients_path_pattern` imply non-empty; free-text `name` (`min: 1, max: 120`) has `ck_clients_name_min_length`. Reserved-slug protection (`api`, `admin`, etc.) lives at the application layer.
- **Lifecycle:** `isActive` (`default true`) is the soft-suspend flag; hard `DELETE` cascades the entire tenant. Carries `createdAt` and `updatedAt` (`defaultNow()`).

### `users.ts` (`users`)

Unified table for tenant staff and the single platform master admin.

- **Single-master invariant:** `ix_users_single_master` (partial unique index on `(1) WHERE is_master`) enforces at most one master account platform-wide by business rule. `ck_users_master_matches_client` (`is_master = (client_id IS NULL)`) guarantees master accounts never belong to a client and tenant users always do.
- **Permissions:** Bitmask `USER_PERMISSIONS` (`reviews = 1`, `menu = 2`, `manageUsers = 4`; `ALL_USER_PERMISSIONS = 7`). `ck_users_permissions_shape` enforces `(is_master AND permissions = 0) OR (NOT is_master AND permissions BETWEEN 0 AND 7)`.
- **Field validation:** `username` (`min: 3, max: 50`, `ck_users_username_pattern` implies length bounds), `passwordHash` (`min: 1, max: 255`, `ck_users_password_hash_min_length` blocks empty hashes), `language` (`LANGUAGES = ["en", "ar"]`, `min: 2, max: 2`, TS enum + `ck_users_language`), and `ix_users_username_per_client` (partial unique on `(client_id, username) WHERE client_id IS NOT NULL`). `USER_LIMITS.password` (`min: 10, max: 72`) documents plaintext input bounds only (not a DB column). Carries `createdAt` and `updatedAt`.

### `reviews.ts` (`reviews`)

Private-feedback submissions from customers (`clientId` FK cascade, `createdAt`).

- **Columns & checks:** Optional `name` (`max: 80`, `default ""`) and `contact` (`max: 120`, `default ""`) intentionally carry no pattern check because anonymous customer contact formats vary freely. Required `message` (`min: 3, max: 1000`) is enforced by `ck_reviews_message_min_length` (`length(trim(message)) >= 3`).
- **Index:** `ix_reviews_client_created` on `(client_id, created_at DESC, id DESC)` for newest-first listing.
- **Layering note:** Endpoint/query limits (`search`, `paging`, `bulkDelete`) are deliberately excluded from `REVIEW_LIMITS`.

## B.3 — Menu tables (`menu-*.ts`)

11 flat `menu-*.ts` files anchored on `menu_config`. Every menu child table carries `config_id` (`integer`) referencing `menu_config(id)` (`ON DELETE cascade ON UPDATE cascade`). Only `menu_config` carries `updatedAt`; the 10 child tables omit it.

### Relationship tree

```
clients (id)
└── menu_config (id PK, unique client_id) [1:1, cascade]
    ├── menu_categories [uq(config_id, id)]
    ├── menu_addons [uq(config_id, id)]
    ├── menu_products [uq(config_id, id), nullable composite FK → categories (no action)]
    │   ├── menu_product_prices [composite FK → products]
    │   ├── menu_product_addons [composite FKs → products, addons]
    │   ├── menu_product_related [2x composite FKs → products (self-ref)]
    │   └── menu_signatures [composite FK → products, unique product_id]
    ├── menu_popups [id PK, unique config_id]
    └── menu_pairings [uq(config_id, id)]
        └── menu_pairing_items [composite FKs → pairings, products]
```

_(Every child table also holds a direct `integer config_id → menu_config(id)` cascade FK.)_

### 1. Anchor — `menu-config.ts` (`menu_config`)

1:1 anchor for a client's menu (`id` identity PK, `clientId` `.notNull()` FK → `clients(id)` cascade, `uniqueIndex("ix_menu_config_client")`, `updatedAt`).

- `currency` (`varchar(3)`) is trusted as the unit for every bare-integer price in the menu. `MENU_CONFIG_LIMITS.currency` (`{ min: 3, max: 3, pattern: /^[A-Z]+$/ }`) stays open to any 3-letter uppercase ISO 4217 code via three distinct, non-overlapping guards: `varchar(3)` (max), `ck_menu_config_currency_min_length` (min 3), and `ck_menu_config_currency_pattern` (uppercase ASCII letters only).

### 2. Menu-level catalogs — `menu-categories.ts`, `menu-addons.ts`

- **`menu_categories`:** Bilingual `nameEn`/`nameAr` (`min: 1, max: 120`, combined `ck_menu_categories_name_min_length`), case- and whitespace-insensitive unique per menu (`ix_menu_categories_name_en/ar` on `(config_id, lower(trim(...)))`), `sortOrder >= 0`, `uq_menu_categories_config_id` backing `menu_products`, and `ix_menu_categories_config(config_id, sort_order, id)`. Flat (no subcategories or images).
- **`menu_addons`:** Reusable per-menu modifier catalog (`nameEn`/`nameAr` unique per menu via `ix_menu_addons_name_en/ar`, `ck_menu_addons_name_min_length`, `price >= 0`, `isAvailable` default `true`), and `uq_menu_addons_config_id` on `(config_id, id)` (which both backs `menu_product_addons` and serves ordered `(config_id, id)` lookups without a duplicate index). Intentionally omits `sortOrder`.

### 3. Product group — `menu-products.ts`, `menu-product-prices.ts`, `menu-product-addons.ts`, `menu-product-related.ts`

- **`menu_products`:** Bilingual `nameEn`/`nameAr` (`min: 1, max: 120`, `ck_menu_products_name_min_length`; duplicates allowed across categories), optional `descriptionEn`/`descriptionAr` (`max: 2000`, `default ""`), optional nullable `image` (`max: 500`, `ck_menu_products_image`), `isAvailable` (`default true`), optional `badge` (`BADGES = ["new", "top"]`, `max: 20`, TS enum + derived `ck_menu_products_badge`), nullable `categoryId` with composite FK `fk_menu_products_category` (`onDelete: "no action"`, `onUpdate: "cascade"`), `sortOrder >= 0`, `uq_menu_products_config_id` backing 5 downstream composite FKs, and indexes `ix_menu_products_config` and `ix_menu_products_config_category`. All pricing is delegated to `menu_product_prices`.
- **`menu_product_prices`:** Supports single-price products (`nameEn = null, nameAr = null`, capped at one unlabeled row per product via partial unique index `ix_menu_product_prices_single_unlabeled`) and labeled size/variant tiers (`max: 60`).
  - `ck_menu_product_prices_name` enforces both-`NULL` or both-non-null-and-non-blank in one check (explicit `IS NOT NULL` prevents SQL 3-valued `NULL` bypass). `MENU_PRODUCT_PRICE_LIMITS` omits `min` because `name` is optional.
  - Pricing invariant: `price >= 0`, `discount` (`default 0`, `0 <= discount <= price`), stored generated `final = price - discount`, `sortOrder >= 0`, composite FK `fk_menu_product_prices_product`, indexes `ix_menu_product_prices_config` and `ix_menu_product_prices_product`.
- **`menu_product_addons`:** Product-to-addon link (`isBaristaWay` default `false`, `sortOrder >= 0`), composite FKs `fk_menu_product_addons_product` and `fk_menu_product_addons_addon`, unique `ix_menu_product_addons_pair(product_id, addon_id)`, and lookup indexes on `config_id`, `(product_id, sort_order, id)`, and `addon_id`.
- **`menu_product_related`:** Self-referential product recommendations (`ck_menu_product_related_no_self`, `sortOrder >= 0`), composite FKs `fk_menu_product_related_product` and `fk_menu_product_related_target` (both tenant-scoped to `menu_products(config_id, id)`), unique `ix_menu_product_related_pair(product_id, related_product_id)`, and lookup indexes on `config_id`, `(product_id, sort_order, id)`, and `related_product_id`.

### 4. Marketing group — `menu-popups.ts`, `menu-signatures.ts`, `menu-pairings.ts`, `menu-pairing-items.ts`

- **`menu_popups`:** 1:1 per menu via `uniqueIndex("ix_menu_popups_config")` with its own identity `id` PK. Optional nullable `image` and `targetUrl` (`max: 500`, non-blank when non-null via `ck_menu_popups_image` / `ck_menu_popups_target_url`; no `min` in `MENU_POPUP_LIMITS`), `enabled` (`default false`), `delaySeconds` (`default 1`, `>= 0`), and `ck_menu_popups_enabled_requires_image` (`NOT enabled OR image IS NOT NULL`).
- **`menu_signatures`:** Ordered featured-products list (`sortOrder >= 0`), composite FK `fk_menu_signatures_product`, unique `ix_menu_signatures_product(product_id)`, and `ix_menu_signatures_config(config_id, sort_order, id)`.
- **`menu_pairings`:** Bundle offers with required bilingual `nameEn`/`nameAr` (`min: 1, max: 120`, `ck_menu_pairings_name_min_length`), `price >= 0`, `discount` (`default 0`, `0 <= discount <= price`), stored generated `final = price - discount` (same pricing pattern as `menu_product_prices`), `isAvailable` (`default true`), `sortOrder >= 0`, `uq_menu_pairings_config_id`, and `ix_menu_pairings_config(config_id, sort_order, id)`.
- **`menu_pairing_items`:** Bundle contents (`quantity` default `1`, `>= 1`; `sortOrder >= 0`), composite FKs `fk_menu_pairing_items_pairing` and `fk_menu_pairing_items_product`, unique `ix_menu_pairing_items_pair(pairing_id, product_id)`, and lookup indexes on `config_id`, `(pairing_id, sort_order, id)`, and `product_id`.

#

---

# Phase C - Repo Engineering

`repositories/` is the data-access layer sitting directly on top of `models/` and `lib/db.ts`. It mirrors `models/` with a flat layout: `_lib.ts` plus 15 static repository classes (4 root/core repos — `database.ts`, `clients.ts`, `users.ts`, `reviews.ts` — and 11 `menu-*.ts` repos, one per table, with no subfolders or barrel `_index.ts`).

## C.1 — Repository-wide rules and conventions

### 1. Layer boundaries

- **Pure Drizzle data access.** Every method takes an optional trailing `executor: DbExecutor = db`, so any operation composes seamlessly inside a caller's `db.transaction(async (tx) => ...)` without duplicating logic.
- **No logging, no `Result`/`Outcome`, no HTTP/route knowledge.** Repositories never import `logger`, `common/returns.ts`, or anything under `routes/`. Unexpected database errors bubble up to the caller; expected absence is represented directly (`null`, `false`, `0`, `[]`).

### 2. Shared vs. file-local helpers

- **`_lib.ts`** holds only small, cross-repository SQL/object primitives (`hasDefinedValues`, `eqOrNull`, `buildNextSortOrder`, `buildSortOrderCase`).
- **No `private static` methods inside repo classes.** Repository classes are static-only namespaces representing the public data-access contract; any single-file helper lives outside the class as an unexported module-level function (e.g., `buildFilter` in `reviews.ts`).

### 3. Derived input & patch types

- **`Insert*Values`** is always derived from `typeof table.$inferInsert` (omitting `createdAt` / `updatedAt` via `Omit<...>` on timestamped tables; Drizzle automatically omits `generatedAlwaysAsIdentity` `id` and `generatedAlwaysAs` `final`). Never hand-copy column shapes.
- **`Update*Patch`** is always `Partial<Pick<Row, ...>>` — an explicit allow-list of mutable columns. Lookup keys on join tables (`addonId`, `relatedProductId`, `productId`) are never patchable.
- **`Update*Entry`** (`{ <key>: number; patch: Update*Patch }`) is exported only on repositories that expose `updateMany`.
- **Inlined `options` vs. exported types:** `Insert*Values`, `Update*Patch`, and `Update*Entry` stay exported because services construct typed objects and arrays with them; single-method `options` objects (`listPage`, `isUsernameTaken`, `isNameTaken`) are inlined directly in the method signature.

### 4. Naming, parameter order, return contract & class layout

- **Canonical method order inside every class:**
  ```
  list*  →  get*  →  exists* / is*  →  insert*  →  update*  →  delete*  →  nextSortOrder / reorder
  ```
- **Relation-lookup naming:** Top-level collection read is always `list(...)` (no scope arg for global tables, `clientId` for `reviews`, `configId` for `menu-*`). Narrower relation filters drop the `Id` suffix (`listByClient`, `listByCategory`, `listByProduct`, `listByAddon`, `listByRelated`, `listByPairing`, `getByClient`, `getByConfig`, `getByProduct`, `existsByClient`, `deleteAllByClient`).
- **Scope-first arguments:** Every scoped getter, mutation, and delete takes `(scope, key, ..., executor = db)` (e.g., `UserRepository.getByUsername(clientId, username)`, `MenuCategoryRepository.getById(configId, id)`). The one structural exception is `UserRepository.delete(id, clientId?)`, where `clientId` is optional (omitted when deleting the master account).
- **Uniform return types:**
  - `list*` → `Row[]` | `get*` → `Row | null` | `exists*` / `is*` → `boolean`
  - `insert` → `Row` | `insertMany` → `Row[]`
  - `update` → `Row | null` | `updateMany` → `Row[]`
  - `delete` → `boolean` | `deleteMany` / `deleteAll*` / `setUncategorized` → `number`
  - `nextSortOrder` → `number` | `reorder` → `void`

### 5. Guards, timestamps & overloading

- **Empty-patch no-op guard:** Every `update(...)` checks `hasDefinedValues(patch)` first; an empty or all-`undefined` patch reads back the existing row without issuing an `UPDATE` or bumping `updatedAt`.
- **Wall-clock `updatedAt`:** All three timestamped mutable tables (`clients`, `users`, `menu_config`) set `updatedAt: sql\`clock_timestamp()\``on update (and`MenuConfigRepository.touch`), so timestamps advance even across statements inside a single transaction.
- **Empty-array short-circuits:** Every `insertMany`, `updateMany`, `deleteMany`, `setUncategorized`, and `reorder` returns early (`[]`, `0`, or `void`) on empty input, avoiding invalid `IN ()` or empty `CASE` SQL.
- **Overloading rule:** TypeScript method overloads are used strictly for single-or-batch utility operations with identical return types (`MenuProductRepository.exists` → `boolean`, `MenuProductRepository.setUncategorized` → `number`). CRUD writes always remain separate (`insert`/`insertMany`, `update`/`updateMany`, `delete`/`deleteMany`) because their return types differ.

### 6. Bulk & deletion policy

- **No `*Many` bulk writes** on root/1:1 tables (`clients`, `users`, `menu-config`, `menu-popups`).
- **Full single + bulk writes** on the 9 multi-row `menu-*` tables (supports bulk admin endpoints and automated menu seeding).
- **`reviews` is immutable** — no `update*`, no `insertMany`; keeps `deleteMany` and `deleteAll` because both back live admin endpoints.
- **`deleteAll*` exists only where a full-collection wipe is an actual operation:** `ReviewRepository.deleteAll(clientId)` and `UserRepository.deleteAllByClient(clientId)`. Menu tables deliberately omit `deleteAll` because `MenuConfigRepository.delete(id)` cascades and wipes an entire menu atomically.

## C.2 — Shared helpers & root repositories

### `_lib.ts`

- `hasDefinedValues(patch)` — guards `update(...)` against empty or all-`undefined` patches.
- `eqOrNull(column, value)` — emits `IS NULL` when `value === null` and `=` otherwise (used for nullable `menu_products.category_id`).
- `buildNextSortOrder(column)` — `coalesce(max(column) + 1, 0)` mapped to `number`.
- `buildSortOrderCase(column, orderedIds)` — builds a single `CASE column WHEN $1::integer THEN $2::integer ... END` expression for atomic single-query `reorder`.

### `database.ts` (`DatabaseRepository`)

- `checkConnection()` (`SELECT 1` health probe) and `resetSchema()` (drops `drizzle` and `public` schemas and recreates `public` for dev/test resets).

### `clients.ts` (`ClientRepository`)

- Single-only tenant repo covering both unique keys (`id`, `path`): `list`, `getById`, `getByPath` (short-circuits paths containing `\0` to `null` so untrusted URL params never crash Postgres with `22021`), `insert`, `update` (bumps `updatedAt`, allows renaming `id` with cascade), `delete`.

### `users.ts` (`UserRepository`)

- **Reads:** `list` (all users, master first then by `clientId`, `username`), `listByClient` (strictly `isMaster = false`), `getById`, `getByUsername(clientId, username)` (hits the partial unique index, never returns master), `getMaster`, `isUsernameTaken(username, { clientId?, excludeId? })` (always checks master collision; checks across all tenants when `clientId` is `null` or omitted).
- **Writes:** `insert`, `update`, `delete(id, clientId?)` (when `clientId` is supplied, enforces `clientId` match and `isMaster = false`), `deleteAllByClient(clientId)` (wipes a client's tenant users while never touching master).

### `reviews.ts` (`ReviewRepository`)

- Uses `private static buildFilter(clientId, { search?, from?, to? })` with LIKE metacharacter escaping (`%`, `_`, `\`).
- **Reads:** `list(clientId)`, `listPage(clientId, { search?, from?, to?, page, perPage })` (returns `{ total, rows }` in parallel; `search` matches `name`, `contact`, `message`, and `to_char(created_at, 'YYYY-MM-DD')`; `from`/`to` apply index-friendly bounds on `ix_reviews_client_created`), `getById(clientId, id)`.
- **Writes:** `insert`, `delete`, `deleteMany`, `deleteAll`.

## C.3 — Menu repositories (`menu-*.ts`)

Every menu child repository scopes tenant-level queries by `configId: number` (referencing `menu_config.id`), matching the Phase B schema.

### 1. Anchor — `menu-config.ts` (`MenuConfigRepository`)

- Single-only 1:1 repo covering both unique keys (`id` PK and `clientId` unique index): `list`, `getById(id)`, `getByClient(clientId)`, `exists(id)`, `existsByClient(clientId)`, `insert`, `update(id, patch)`, `touch(id)` (explicit `updatedAt` bump invoked by menu services on child edits), `delete(id)` (cascades entire menu).

### 2. Menu-level catalogs — `menu-categories.ts`, `menu-addons.ts`

- **`MenuCategoryRepository`:** `list`, `getById`, `getByNameEn`, `getByNameAr` (matching `lower(trim(...))` unique indexes), `isNameTaken`, `insert`, `insertMany`, `update`, `updateMany`, `delete`, `deleteMany`, `nextSortOrder`, `reorder`.
- **`MenuAddonRepository`:** identical shape without ordering (`list`, `getById`, `getByNameEn`, `getByNameAr`, `isNameTaken`, `insert`, `insertMany`, `update`, `updateMany`, `delete`, `deleteMany`).

### 3. Product group — `menu-products.ts`, `menu-product-prices.ts`, `menu-product-addons.ts`, `menu-product-related.ts`

- **`MenuProductRepository`:** `list`, `listByCategory(configId, categoryId | null)`, `getById`, overloaded `exists(configId, id | ids)`, `insert`, `insertMany`, `update`, `updateMany`, overloaded `setUncategorized(configId, categoryId | categoryIds)` (clears `category_id = NULL` in one SQL statement prior to category deletion, required by `fk_menu_products_category`'s `ON DELETE NO ACTION`), `delete`, `deleteMany`, `nextSortOrder(configId, categoryId | null)`, `reorder(configId, categoryId | null, orderedIds)`.
- **Product-relation trio (`menu-product-prices`, `menu-product-addons`, `menu-product-related`):** all three follow one symmetric structure — direct zero-join `list(configId)` via each table's `config_id` index, `listByCategory(configId, categoryId | null)` via `menu_products` join, `listByProduct(productId)`, `getById(productId, id)`, `insert`/`insertMany`, `update`/`updateMany`, `delete`/`deleteMany`, `nextSortOrder(productId)`, `reorder(productId, ordered*)` — plus each table's specific index/unique lookups:
  - `MenuProductPriceRepository`: `getSingleByProduct(productId)` (covers `ix_menu_product_prices_single_unlabeled`). Writes key by row `id`.
  - `MenuProductAddonRepository`: `listByAddon(addonId)` (uses `ix_menu_product_addons_addon`), `getByProductAndAddon(productId, addonId)`. Writes key by `addonId`.
  - `MenuProductRelatedRepository`: `listByRelated(relatedProductId)` (uses `ix_menu_product_related_target`), `getByProductAndRelated(productId, relatedProductId)`. Writes key by `relatedProductId`; `UpdateMenuProductRelatedPatch` allows only `"sortOrder"`.

### 4. Marketing group — `menu-popups.ts`, `menu-signatures.ts`, `menu-pairings.ts`, `menu-pairing-items.ts`

- **`MenuPopupRepository`:** single-only 1:1 repo: `getById(id)`, `getByConfig(configId)`, `insert`, `update(configId, patch)`, `delete(configId)` (mutations scope by `configId` for caller ergonomics since every menu route operates in a `configId` context).
- **`MenuSignatureRepository`:** `list`, `getById`, `getByProduct`, `exists(configId, productId)`, `insert`, `insertMany`, `delete(configId, productId)`, `deleteMany(configId, productIds)`, `nextSortOrder`, `reorder(configId, orderedProductIds)` (no `update*` — only `sortOrder` is mutable, handled by `reorder`).
- **`MenuPairingRepository`:** `list`, `getById`, `insert`, `insertMany`, `update`, `updateMany` (patching `nameEn`, `nameAr`, `price`, `discount`, `isAvailable`, `sortOrder`), `delete`, `deleteMany`, `nextSortOrder`, `reorder`.
- **`MenuPairingItemRepository`:** direct zero-join `list(configId)`, `listByPairing(pairingId)`, `listByProduct(productId)` (uses `ix_menu_pairing_items_product`), `getById(pairingId, id)`, `getByPairingAndProduct(pairingId, productId)`, `insert`, `insertMany`, `update`/`updateMany` (keyed by `productId`, patching `quantity`/`sortOrder`), `delete`/`deleteMany`, `nextSortOrder`, `reorder`.

#

---

# Phase D - Features & Operational Scripts

## D.1 — Operational CLI scripts architecture (`scripts/`)

Operator and developer workflows that should never be exposed over HTTP (database migrations/resets, client provisioning, master/tenant user bootstrapping) live in `backend/scripts/` and are invoked through `package.json`:

```
npm run script:<name> -- <command> [args] [options]
```

Every `script:*` entry runs directly on Node (`>=22.18.0`) via `node --env-file-if-exists=.env --experimental-strip-types backend/scripts/<name>.ts` — zero compile step, full TypeScript type safety, and automatic `.env` loading.

### 1. Shared parser — `scripts/lib/cli-args.ts`

A small, unopinionated argument parser wrapping Node's built-in `node:util` `parseArgs` with zero external CLI dependencies — scripts keep full control of their own `main()` flow instead of coupling to a framework runner:

- **`CommandSpec`** (`{ args: number; options: ParseArgsOptionsConfig }`) — each script declares its CLI surface as a single `COMMANDS` map verified with `satisfies Record<string, CommandSpec>`.
- **`parseCliCommand<T>(commands)`** — generic over `T`, preserving literal command keys (`ParsedCommand<Extract<keyof T, string>>`) so `switch (command)` is exhaustively type-checked. Returns `Outcome<ParsedCommand<...>, CliFailureReason>` (`"no_command" | "invalid_options" | "unknown_command" | "wrong_arguments"`).
- **Guards:** rejects missing commands (`no_command`), leading-flag invocations like `--help` (`invalid_options`), non-own prototype keys via `Object.hasOwn(commands, commandName)` (`unknown_command`), unknown/malformed flags from `parseArgs` (normalizing `Error.message` into `cause`), and positional count mismatches (`wrong_arguments`).

### 2. `Outcome` (never `Result`) and deterministic exit codes

- **Why `Outcome`, not `Result`:** `Result` is HTTP-facing (`AppError` → status code). Scripts have no HTTP layer, so fallible helpers (`parseCliCommand`, `runDrizzleKit`, validators, DB assertions) return `Outcome<Value, FailureReason>` with script-local failure unions extending `CliFailureReason`.
- **Exit code bands** (typed exhaustively in each script via `EXIT_CODE: Record<FailureReason, number>` so adding a failure reason without assigning an exit code fails to compile):
  - `0` — `SUCCESS`
  - `101–104` — shared `CliFailureReason` errors (`101` `no_command`, `102` `invalid_options`, `103` `unknown_command`, `104` `wrong_arguments`)
  - `201+` — script-specific domain failures (e.g., missing `--yes`, duplicate key, missing entity, external tool failure)
  - `255` — `UNEXPECTED_ERROR` (uncaught runtime/DB exceptions)

### 3. Standard script lifecycle & safety rules

1. **Destructive commands require `--yes`:** Checked in `main()` before invoking the command function so handlers only receive ready-to-execute inputs; missing `--yes` prints a concise error and returns its `201+` exit code.
2. **Concise error output:** Known failures print `${cause}` directly to `stderr` (reserving `USAGE` for `help`) and return `EXIT_CODE[error]`; unexpected thrown errors are caught once at the top level and return `255`.
3. **Clean process exit:** `main()` returns `Promise<number>` and assigns `process.exitCode = code` (never calling `process.exit(...)` abruptly), with `.finally(() => db.$client.end())` closing the PostgreSQL pool cleanly before Node exits.
4. **No HTTP/service duplication:** Scripts call repositories and `lib/` utilities directly (`DatabaseRepository`, `ClientRepository`, `UserRepository`, `hashPassword`) and validate inputs with Zod against model `*_LIMITS` where applicable.

## D.2 — Database feature (`routes/database/` + `scripts/database.ts`)

Owns database liveness over HTTP and centralizes all schema/migration lifecycle operations in one CLI.

### 1. HTTP Health Check — `routes/database/`

Exposes a single public endpoint mounted at `/api` (first in `app.ts`):

- **`GET /api/health`** (`DatabaseController.routes()` → `DatabaseController.health` → `DatabaseService.health()` → `DatabaseRepository.checkConnection()`):
  - Runs `SELECT 1` through the shared connection pool.
  - **Healthy:** returns `Result.ok()` → `handleResult` responds **`204 No Content`** with an empty body (plus `x-request-id` and `secureHeaders()`).
  - **Unhealthy:** any thrown DB error bubbles out of `DatabaseService` to `app.onError`, which logs at `error` level with full `err` stack + `requestId` and responds **`500`** `{ errorCode: "GLOBAL_SERVER_ERROR" }` without leaking database internals.
  - **Intentionally minimal:** no authentication, no rate-limit, no compression (empty body), and no other routes (`POST /api/health` falls through to `404 GLOBAL_NOT_FOUND`).

### 2. Centralized DB CLI — `scripts/database.ts` (`npm run script:database -- <command>`)

Centralizes every Drizzle Kit and schema-reset task so developers never invoke raw `drizzle-kit` commands directly:

- **`help`** — prints usage and exits `0`.
- **`generate` / `migrate` / `studio`** — spawns the local `node_modules/drizzle-kit/bin.cjs` via `runDrizzleKit(command)` (returning `Outcome<void, FailureReason>`) with `stdio: "inherit"`. Injects `--network-family-autoselection-attempt-timeout=2000` into the child process's `NODE_OPTIONS` (deduplicated if already set) so Drizzle Kit's own connection avoids IPv6/IPv4 happy-eyeballs timeouts against Neon PostgreSQL. Handles spawn `result.error`, treats `SIGINT` (Ctrl+C in `studio`) as `Outcome.ok()`, and maps non-zero status to `drizzle_kit_failed`.
- **`reset --yes`** — `main()` enforces `--yes` (exiting `201` if omitted); `reset()` logs the target host/DB parsed from `env.databaseUrl` and runs `DatabaseRepository.resetSchema()` (`DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public`).
- **Exit codes:** `0` (ok), `101–104` (CLI parse errors), `201` (`reset_without_confirmation`), `202` (`drizzle_kit_failed`), `255` (unexpected error).

## D.3 — Clients feature (`scripts/clients.ts`)

Pure operator CLI (`npm run script:clients -- <command>`) — intentionally no HTTP routes, since tenant provisioning, suspension, ID/path renaming, and cascading tenant deletion are platform-admin-only operations.

### Commands & behavior

- **`help`** — prints usage and exits `0`.
- **`list`** — calls `ClientRepository.list()` and prints `console.table(rows)` (or a creation hint when empty).
- **`create <id> <path> <name>`** — validates all 3 inputs via `Validate` (Zod schemas derived directly from `CLIENT_LIMITS`, trimming `name`), verifies uniqueness via `assertIdAvailable` / `assertPathAvailable`, and inserts an active client.
- **`edit <id> [--name] [--id] [--path]`** — `main()` requires at least one option (exit `201` otherwise); `edit()` validates supplied fields, loads the client via `assertClient`, checks uniqueness only when `newId` or `newPath` actually changes, and updates via `ClientRepository.update` (renaming `id` cascades cleanly through `users`, `reviews`, and `menu_config`).
- **`enable <id>` / `disable <id>`** — single atomic `ClientRepository.update(id, { isActive: true | false })`, returning `client_not_found` (`206`) if no row matched.
- **`delete <id> --yes`** — `main()` enforces `--yes` (exit `202` if omitted); `remove()` runs a single atomic `ClientRepository.delete(id)` (cascades all tenant data while leaving the master user untouched), returning `client_not_found` (`206`) if no row matched, then performs best-effort `deletePrefix("${id}/")` to clean up the client's R2 images (warning on R2 failure without masking the DB deletion).

### Exit codes

- `0` (ok), `101–104` (CLI parse errors), `201` (`edit_without_options`), `202` (`delete_without_confirmation`), `203` (`invalid_id`), `204` (`invalid_path`), `205` (`invalid_name`), `206` (`client_not_found`), `207` (`duplicate_id`), `208` (`duplicate_path`), `255` (unexpected error).

## D.4 — Auth feature (`routes/auth/`)

Handles stateless HS256 Bearer JWT authentication and permission authorization across all admin routes. Exposes **one** public endpoint (`POST /api/:clientPath/admin/login`); everything else is reusable Hono middleware (`requireAuth`, `requireUser`, `requirePermission`).

### 1. DTOs & Errors (`dtos/`, `errors.ts`)

- **Self-contained (no cross-feature dependency on `routes/users/errors.ts` or `user-write-dto.ts`):**
  - `loginInputSchema` (`auth-write-dto.ts`): `.strict()` object with `username` (`.trim().toLowerCase().min(1).max(USER_LIMITS.username.max)` + no `\0` NUL bytes) and `password` (`.min(1).max(USER_LIMITS.password.max)` + `!isPasswordTruncated(value)`).
  - `UserLoginResponse` (`auth-read-dto.ts`): `{ token: string; user: UserProfile }` (never includes `passwordHash`).
- **Narrowed field errors (`AuthFieldErrors`):** only `USERNAME_REQUIRED`, `PASSWORD_REQUIRED`, and `INVALID_INPUT` (short/malformed usernames fail login with `401 INVALID_CREDENTIALS` instead of leaking username format rules).
- **Domain errors (`AuthErrors`):** `UNAUTHORIZED` (401), `TOKEN_EXPIRED` (401), `INVALID_CREDENTIALS` (401), `CLIENT_INACTIVE` (403), `INSUFFICIENT_PERMISSIONS` (403), `CLIENT_NOT_FOUND` (404).

### 2. Service (`service.ts` — `AuthService`)

Pure business logic with no Hono context types; internal helpers (`resolveLoginCandidate`, `loadAuthenticatedUser`, `verifyTenantAccess`, `hasPermissions`) stay unexported at module level:

- **`login(clientPath, input)`** — 4-step constant-time flow:
  1. Fetches `client` (`getByPath`) and `master` (`getMaster`) in parallel.
  2. Resolves the matching user via `resolveLoginCandidate` (`"master"` | `"tenant"` | `"none"`) — checks master first (skipping the tenant lookup when matched, since master and tenant usernames are disjoint).
  3. Runs **one** `verifyPassword` call (`candidate.user.passwordHash` or `null` → `DUMMY_HASH`) — rejecting `"none"` or mismatch with `401 INVALID_CREDENTIALS`.
  4. Enforces user-type access rules (`"tenant"` requires `client.isActive`, else `403 CLIENT_INACTIVE`; `"master"` bypasses inactive/missing client) and issues the JWT.
- **`authenticateForClient(authHeader, clientPath)`** → `Result<{ user, clientId }>`: verifies JWT + loads user + enforces `user.clientId === token.clientId` via `loadAuthenticatedUser`. Master requires a resolved client (`404 CLIENT_NOT_FOUND` if missing, bypasses `isActive`); tenant users verify path match (`401`) and `isActive` (`403`) via `verifyTenantAccess`.
- **`authenticateUser(authHeader, clientPath)`** → `Result<User>`: same checks for tenant users, but master succeeds without requiring `:clientPath` to match a client (so master can always access `/admin/me`).
- **`authorizePermission(user, required)`** → `Result<void>`: passes if `user.isMaster` or `(user.permissions & required) === required`; otherwise `403 INSUFFICIENT_PERMISSIONS`.

### 3. Controller & Middlewares (`controller.ts` — `AuthController`)

Owns the two Hono `Env` types consumed by downstream controllers: `AuthContextEnv` (`{ Variables: { user: User; clientId: string } }`) and `AuthUserContextEnv` (`{ Variables: { user: User } }`).

- **`POST /api/:clientPath/admin/login`** — rate-limited (`10` requests / `15` min per client IP); returns `200 UserLoginResponse` (`400`, `401`, `403`, `429`). _(No `/logout` route — Bearer JWTs are stateless.)_
- **`AuthController.requireAuth`** — calls `AuthService.authenticateForClient`, sets `user` and `clientId` on context (`401`, `403`, `404`).
- **`AuthController.requireUser`** — calls `AuthService.authenticateUser`, sets `user` only (`401`, `403`), used on `/admin/me`.
- **`AuthController.requirePermission(flag)`** — calls `AuthService.authorizePermission(c.get("user"), flag)` (`403`).
- **Accepted tradeoff:** User deletion, client deactivation, and permission changes take effect immediately (DB-loaded per request), while password changes do not revoke already-issued JWTs until their 2-hour `exp` expires (standard stateless-JWT tradeoff).

## D.5 — Users feature (`routes/users/` + `scripts/users.ts`)

Manages self-service profile updates, tenant admin user CRUD (guarded by `manageUsers` permission, treating `manageUsers` as full tenant admin), and operator CLI management for both tenant and master accounts.

### 1. DTOs & Errors (`routes/users/dtos/`, `errors.ts`)

- **`UserProfile` / `toUser(row)` (`user-read-dto.ts`):** `{ id, username, language: Language, isMaster, permissions }` — shared with `routes/auth/` and never exposes `passwordHash` or `clientId`.
- **Write schemas (`user-write-dto.ts`):** all `.strict()` and derived from `USER_LIMITS`, `LANGUAGES`, `ALL_USER_PERMISSIONS`:
  - `userUsernameSchema`: `.trim().toLowerCase().min(3).max(50).regex(USER_LIMITS.username.pattern)`.
  - `userPasswordSchema`: `.min(10).max(72)` + `!isPasswordTruncated(value)` (72 UTF-8 bytes, matching `auth-write-dto.ts`).
  - `userLanguageSchema`: `z.enum(LANGUAGES)`.
  - `userPermissionsSchema`: integer `0..ALL_USER_PERMISSIONS`.
  - `userIdParamSchema`: numeric `:id` parsed and bounded to Postgres `int32` (`1..2_147_483_647`).
  - `updateProfileInputSchema` (`currentPassword` optional `min(1).max(72)` + `!isPasswordTruncated`, requires at least one of `username | password | language`) and `updateUserInputSchema` (requires at least one of `username | password | language | permissions`).
- **Errors (`errors.ts`):**
  - `UserErrors`: `INVALID_CURRENT_PASSWORD` (401), `CANNOT_UPDATE_SELF` (403), `CANNOT_DELETE_SELF` (403), `USER_NOT_FOUND` (404), `USERNAME_TAKEN` (409).
  - `UserFieldErrors` + `USER_FIELD_ERROR_MAP`: `USERNAME_REQUIRED` / `TOO_SHORT` / `TOO_LONG` / `INVALID_FORMAT`, `PASSWORD_REQUIRED` / `TOO_SHORT` / `TOO_LONG` (including `custom` for >72 UTF-8 bytes on both `password` and `currentPassword`), `CURRENT_PASSWORD_REQUIRED`, `LANGUAGE_INVALID`, `PERMISSIONS_INVALID`, `INVALID_INPUT`.

### 2. Service & Controller (`routes/users/service.ts`, `controller.ts`)

- **Self-profile routes** (protected by `AuthController.requireUser` — works for master even without a valid `:clientPath`, and consumes `c.get("user")` directly without a redundant `getById` query):
  - **`GET /api/:clientPath/admin/me`** → `UsersController.getProfile` maps `c.get("user")` directly via `toUser` → `200 UserProfile` (no service method needed).
  - **`PATCH /api/:clientPath/admin/me`** → `UsersService.updateProfile(user, input)` → `200 UserProfile`. Changing `password` requires `currentPassword` (`400 CURRENT_PASSWORD_REQUIRED`) verified via `verifyPassword` (`401 INVALID_CURRENT_PASSWORD`), then delegates persistence to the shared `applyUserUpdate` helper (checking `assertUsernameAvailable` only when `username` changes, hashing `password`, and skipping empty patches).
- **Tenant user management routes** (protected by `AuthController.requireAuth` + `AuthController.requirePermission(USER_PERMISSIONS.manageUsers)` — `manageUsers` acts as full tenant admin; every service method is scope-first `(clientId, ...)`, with `actorId` trailing only on self-guarded `update`/`delete`):
  - **`GET /api/:clientPath/admin/users`** (`list(clientId)`) & **`GET /api/:clientPath/admin/users/:id`** (`getById(clientId, id)`) — tenant-scoped only (`target.clientId === clientId && !target.isMaster`, else `404 USER_NOT_FOUND`, keeping master and cross-tenant users invisible).
  - **`POST /api/:clientPath/admin/users`** (`create(clientId, input)`) — checks `assertUsernameAvailable` (`409`), hashes password, and inserts a non-master tenant user (`200 UserProfile`).
  - **`PATCH /api/:clientPath/admin/users/:id`** (`update(clientId, id, input, actorId)`) — resolves tenant user (`404`), blocks self-update (`403 CANNOT_UPDATE_SELF`), and delegates to `applyUserUpdate`.
  - **`DELETE /api/:clientPath/admin/users/:id`** (`delete(clientId, id, actorId)`) — resolves tenant user (`404`), blocks self-delete (`403 CANNOT_DELETE_SELF`), and deletes tenant-scoped via `UserRepository.delete(target.id, clientId)` (`204`).
- **Accepted tradeoffs:** `PATCH /admin/me` is intentionally not rate-limited (already gated by an active JWT + bcrypt), and simultaneous duplicate-username writes that race past `assertUsernameAvailable` during the ~100ms bcrypt window bubble up Postgres `23505` as `500` rather than adding per-service unique-violation catches.

### 3. Operational CLI (`scripts/users.ts` — `npm run script:users -- <command>`)

Follows the D.1 CLI standard (`FailureReason`, direct `Outcome` passthroughs, concise `stderr`, exhaustive `switch`, `--yes` confirmation in `main()`), validating passwords with `!isPasswordTruncated` and usernames/languages/permissions against `models/users.ts`:

- **Tenant commands:** `help`, `list [--client <id>]`, `create <client-id> <username> <password> [--language] [--permissions]` (defaults: `"en"`, `"all"`), `edit <client-id> <username> [--username] [--password] [--language] [--permissions]`, `delete <client-id> <username> --yes`.
- **Master commands:** `master-show`, `master-create <username> <password> [--language]`, `master-edit [--username] [--password] [--language]`, `master-delete --yes`.
- **Permission syntax:** comma-separated names (`reviews, menu, manageUsers`), `"all"`, `"none"`, or integer bitmask (`0–7`).
- **Exit codes:** `0` (ok), `101–104` (CLI parse errors), `201` (`edit_without_options`), `202` (`delete_without_confirmation`), `203` (`invalid_username`), `204` (`invalid_password`), `205` (`invalid_language`), `206` (`invalid_permissions`), `207` (`client_not_found`), `208` (`user_not_found`), `209` (`master_not_found`), `210` (`master_already_exists`), `211` (`duplicate_username`), `255` (unexpected error).

## D.6 — Reviews feature (`routes/reviews/`)

Handles public customer feedback submission (with rate limiting and spam honeypot) and authenticated admin review browsing, filtering, and deletion. Reviews are immutable once created (`no PATCH`).

### 1. DTOs & Errors (`routes/reviews/dtos/`, `errors.ts`)

- **Read DTOs (`review-read-dto.ts`):** `ReviewDto` (`{ id, name, contact, message, createdAt }` with ISO-8601 `createdAt`, omitting `clientId`), `ReviewPageDto` (`{ items, page, perPage, total, totalPages }`), and `toReview(row)`.
- **Write schemas (`review-write-dto.ts`):** all text fields guard against `\0` NUL bytes (`noNullBytes`), and integer IDs use `.refine(...)` so invalid elements in `ids` fall back cleanly to `INVALID_INPUT` instead of mis-mapping `path[0]="ids"` to `NO_IDS_PROVIDED` / `TOO_MANY_IDS`:
  - `createReviewInputSchema` (`.strict()`): `message` (`.trim().min(3).max(1000)`), optional `name` (`.trim().max(80)`, default `""`), optional `contact` (`.trim().max(120)`, default `""`), optional `website` honeypot (default `""`, stripped before entering `ReviewsService`).
  - `listReviewsQuerySchema` (`.strict()`): optional `q` (`.trim().max(120)`, blank → `undefined`), optional `from` / `to` (`z.iso.date()`, `from` at `00:00:00.000Z`, `to` at `23:59:59.999Z` inclusive, enforcing `from <= to`), `page` (`1..10_000`, default `1`), `perPage` (`1..100`, default `20`).
  - `reviewIdParamSchema`: numeric `:id` bounded to PG `int32` (`1..2_147_483_647`).
  - `deleteReviewsInputSchema` (`.strict()`): `ids` array (`1..100` positive PG `int32`s, deduplicated after `.max(100)`).
- **Errors (`errors.ts`):**
  - `ReviewErrors`: `CLIENT_INACTIVE` (403), `CLIENT_NOT_FOUND` (404), `REVIEW_NOT_FOUND` (404).
  - `ReviewFieldErrors` + `REVIEW_FIELD_ERROR_MAP`: `MESSAGE_REQUIRED` / `TOO_SHORT` / `TOO_LONG`, `NAME_TOO_LONG`, `CONTACT_TOO_LONG`, `SEARCH_TOO_LONG`, `NO_IDS_PROVIDED`, `TOO_MANY_IDS`, `INVALID_INPUT`.

### 2. Service & Controller (`routes/reviews/service.ts`, `controller.ts`)

- **Public submission:**
  - **`POST /api/:clientPath/review`** — rate-limited (`10` requests / `10` min per IP). If the `website` honeypot is non-empty, `ReviewsController.create` silently returns `204` without hitting the DB. Otherwise `ReviewsService.create(clientPath, input)` verifies the client exists (`404 CLIENT_NOT_FOUND`) and is active (`403 CLIENT_INACTIVE`), inserts the review, and returns `204`.
- **Admin routes** (protected by `AuthController.requireAuth` + `AuthController.requirePermission(USER_PERMISSIONS.reviews)`; all service methods are scope-first `(clientId, ...)`):
  - **`GET /api/:clientPath/admin/reviews`** (compressed in `app.ts`) → `ReviewsService.list(clientId, query)` → `ReviewRepository.listPage` (escaped `ILIKE` search across `name`, `contact`, `message`, `to_char(created_at, 'YYYY-MM-DD')` plus indexed `from`/`to` range bounds) → `200 ReviewPageDto`.
  - **`GET /api/:clientPath/admin/reviews/:id`** → `ReviewsService.getById(clientId, id)` → `200 ReviewDto` or `404 REVIEW_NOT_FOUND`.
  - **`DELETE /api/:clientPath/admin/reviews/:id`** → `ReviewsService.delete(clientId, id)` → `204` or `404 REVIEW_NOT_FOUND`.
  - **`POST /api/:clientPath/admin/reviews/delete`** → `ReviewsService.deleteMany(clientId, ids)` → `200 { deleted: number }` (bulk delete, `1–100` IDs, tenant-safe).
  - **`POST /api/:clientPath/admin/reviews/delete-all`** → `ReviewsService.deleteAll(clientId)` → `200 { deleted: number }`.

## D.7 — Menu feature (`routes/menu/`)

Unlike the smaller single-table features (`auth`, `users`, `reviews`), `menu` spans 11 tables and 8 sub-domains (`menu` public read, `config`, `categories`, `addons`, `products`, `popup`, `signatures`, `pairings`). It therefore groups files by layer subfolder (`dtos/read/`, `dtos/write/`, `errors/`, `services/`, `controllers/`), assembled at `controller.ts` (`MenuController.routes()`).

### D.7.1 — Read DTOs & Public Menu Read (`dtos/read/*`, `errors/menu.ts`, `services/menu.ts`, `controllers/menu.ts`)

- **Read DTOs (`dtos/read/`):** cover all 11 menu tables while stripping internal `clientId` / `configId` foreign keys and pairing bilingual columns into `LocalizedText` (`{ en, ar }`):
  - `config.ts` (`MenuConfigDto` / `toMenuConfig`): `{ id: number, currency, updatedAt }` (uses surrogate `menu_config.id`, never `clientId`).
  - `categories.ts` (`MenuCategoryDto`), `addons.ts` (`MenuAddonDto`), `popup.ts` (`MenuPopupDto`), `signatures.ts` (`MenuSignatureDto`).
  - `products.ts` (`MenuProductDto` with nullable `image: string | null`, nullable `categoryId`, nullable `badge`, plus nested `MenuProductPriceDto` with nullable `name` & generated `final`, `MenuProductAddonDto` with `isBaristaWay`, and `MenuProductRelatedDto`).
  - `pairings.ts` (`MenuPairingDto` with `name: LocalizedText`, `isAvailable`, `price`, `discount`, generated `final`, `sortOrder`, and nested `MenuPairingItemDto[]`).
  - `menu.ts` (`MenuDto` / `toMenu`): assembles all 11 tables via a shared `groupBy` helper preserving each repository's sort order; hides unpublished popups on the public menu (`popup: rows.popup?.enabled ? toMenuPopup(rows.popup) : null`).
- **Errors (`errors/menu.ts`):** `MenuErrors` — `CLIENT_INACTIVE` (403), `CLIENT_NOT_FOUND` (404), `MENU_NOT_FOUND` (404).
- **Service (`services/menu.ts` — `MenuService.get(clientPath)`):** resolves active client (`404` / `403`), resolves `MenuConfigRepository.getByClient(client.id)` first (`404 MENU_NOT_FOUND` before issuing child queries), then fetches all 10 child tables in one parallel `Promise.all` keyed by integer `config.id` and returns `toMenu(...)`.
- **Controller (`controllers/menu.ts` — `MenuReadController`):**
  - **`GET /api/:clientPath/menu`** (compressed in `app.ts`) — wraps `MenuReadController.get` in Hono `etag({ weak: true, retainedHeaders })` retaining `RETAINED_304_HEADERS` plus CORS headers (`access-control-allow-origin`, `access-control-allow-credentials`, `access-control-expose-headers`) and sets `Cache-Control: no-cache` on `200` responses so browsers revalidate conditional `If-None-Match` requests cleanly (`200`, `304`, `403`, `404`).

### D.7.2 — Menu Config (`errors/config.ts`, `services/config.ts`, `controllers/config.ts` + `scripts/menu/index.ts`)

`menu_config` intentionally splits **reads (HTTP)** from **writes (CLI)** rather than exposing full CRUD over HTTP:

- **Why reads are HTTP:** the admin dashboard needs `currency` and `updatedAt` to display/edit menu prices — including when `master` is pre-building a menu on an **inactive** client before launch (where public `GET /api/:clientPath/menu` returns `403 CLIENT_INACTIVE`). Public visitors receive the same `MenuConfigDto` embedded inside `GET /api/:clientPath/menu`.
- **Why writes are CLI-only (no `dtos/write/config.ts`, no `POST`/`PATCH`/`DELETE` routes):**
  1. Provisioning a menu (`create`) and wiping an entire menu (`delete --yes`, cascading all 10 child tables) are platform-onboarding/operator actions — the same trust boundary as `scripts/clients.ts`.
  2. Every price column across all menu tables is a bare integer with no per-row currency; blocking HTTP `PATCH` prevents tenant staff with `menu` permission from accidentally flipping `EGP` → `USD` and silently corrupting every displayed price.
- **Read-only Admin API & Shared Menu Middleware (`controllers/config.ts`, `services/config.ts`):**
  - `MenuConfigService.getByClient(clientId)` resolves `MenuConfigRepository.getByClient(clientId)` → `Result<MenuConfig>` or `404 MENU_NOT_FOUND` (`MenuConfigErrors`).
  - `MenuConfigController.requireMenuConfig` (Hono middleware exporting `MenuConfigContextEnv` = `AuthContextEnv["Variables"] & { menuConfig: MenuConfig }`) runs after `AuthController.requireAuth` + `AuthController.requirePermission(USER_PERMISSIONS.menu)` on admin menu routes, injecting `menuConfig` onto the context and owning `404 MENU_NOT_FOUND` in one place so sibling menu services take integer `configId` directly.
  - **`GET /api/:clientPath/admin/menu/config`** runs `requireMenuConfig` and maps `c.get("menuConfig")` via `toMenuConfig` → `200 MenuConfigDto` (`{ id, currency, updatedAt }`, never exposing `clientId`).
- **Write-side Operational CLI (`scripts/menu/index.ts` — `npm run script:menu -- <command>`):**
  - Follows the D.1 standard (`FailureReason`, direct `Outcome` passthroughs, exhaustive `switch`, concise `stderr`, `--yes` guard, `.finally(() => db.$client.end())`), split into two command groups:
    1. **Menu config commands:** `help`, `list`, `create <client-id> <currency>`, `edit <client-id> --currency <currency>`, `delete <client-id> --yes` (cascades all 10 child menu tables while preserving the `clients` row, then performs best-effort `deletePrefix("${clientId}/")` to remove R2 menu images).
    2. **Spreadsheet commands (`.xlsx` — Excel & Google Sheets compatible, orchestrated across `scripts/menu/{sheet,mapper,export,import}.ts`):** `template <file.xlsx>`, `export <client-id> <file.xlsx>`, `import <client-id> <file.xlsx> [--dry-run] [--yes]`.
  - **Validation:** `Validate.currency` trims, uppercases, and enforces `MENU_CONFIG_LIMITS.currency` (`3`-letter uppercase ISO 4217 `/^[A-Z]+$/`).
  - **Exit codes:** `0` (ok), `101–104` (CLI parse errors), `201` (`edit_without_options`), `202` (`delete_without_confirmation`), `203` (`invalid_currency`), `204` (`client_not_found`), `205` (`menu_not_found`), `206` (`menu_already_exists`), `207` (`import_deletions_without_confirmation`), `208` (`invalid_sheet`), `209` (`file_error`), `255` (unexpected error).

### D.7.3 — Menu Categories (`dtos/write/categories.ts`, `errors/categories.ts`, `services/categories.ts`, `controllers/categories.ts`)

Manages ordered, bilingual category groups for both the admin dashboard (create, edit, reorder, delete) and automated bulk seeding (`POST /bulk`, `PATCH /bulk`, `POST /delete`).

- **DTOs & Errors (`dtos/read/categories.ts`, `dtos/write/categories.ts`, `errors/categories.ts`):**
  - Read: `MenuCategoryDto` (`{ id, name: { en, ar }, sortOrder }`).
  - Write schemas (all `.strict()`, reusing `MENU_CATEGORY_LIMITS.name` `1..120` via `safeString` with trim + `\0` guard; only endpoint schemas and inferred types exported): `createMenuCategoryInputSchema`, `createManyMenuCategoriesInputSchema` (`1..100` items), `updateMenuCategoryInputSchema` (`nameEn?`, `nameAr?`, at least one required), `updateManyMenuCategoriesInputSchema` (`1..100` items with unique positive PG `int32` `id`s), `reorderMenuCategoriesInputSchema` (`uniquePositiveIds()`), plus shared `idParamSchema` and `deleteIdsInputSchema` (`1..100` IDs, deduplicated after `.max(100)`).
  - `MenuCategoryErrors`: `CATEGORY_NOT_FOUND` (404), `CATEGORY_NAME_TAKEN` (409), `INVALID_IDS` (400). (`MENU_NOT_FOUND` is owned by `MenuConfigController.requireMenuConfig`.)
  - `MenuCategoryFieldErrors` + `MENU_CATEGORY_FIELD_ERROR_MAP`: `NAME_EN_REQUIRED` / `TOO_SHORT` / `TOO_LONG`, `NAME_AR_REQUIRED` / `TOO_SHORT` / `TOO_LONG`, `NO_IDS_PROVIDED`, `TOO_MANY_IDS`, `INVALID_IDS`, `INVALID_INPUT`.
- **Service (`services/categories.ts` — `MenuCategoryService`):**
  - Every method takes integer `configId: number` directly (resolved upstream by `MenuConfigController.requireMenuConfig`), scoping all queries to `configId`.
  - **Uniqueness:** `nameEn` and `nameAr` are checked independently (`trim().toLowerCase()`, matching `ix_menu_categories_name_en` / `ix_menu_categories_name_ar`; identical English and Arabic text on the same category is allowed). `createMany` checks both DB and intra-batch duplicates atomically; `update` excludes self so case-only renames succeed; `updateMany` validates the full final state across all tenant categories and runs `stageConflictingNames` (`__tmp_<uuid>_<id>`) inside the transaction whenever a 2-way swap or N-way chain shift would temporarily collide on a unique index.
  - **Product Uncategorization on Delete:** because `menu_products.fk_menu_products_category` uses `ON DELETE NO ACTION`, both `delete` and `deleteMany` call `MenuProductRepository.setUncategorized(configId, id | ids, tx)` inside the same transaction before deleting the category row(s), moving affected products cleanly to `"No category"` (`categoryId = null`).
  - **Cache invalidation hygiene:** `MenuConfigRepository.touch(configId, tx)` runs on every real mutation and is intentionally skipped on no-op `update` / `updateMany` / `reorder` and zero-match `deleteMany` (`{ deleted: 0 }`) so public ETag caching stays warm.
- **Controller (`controllers/categories.ts` — `MenuCategoryController`):**
  - All 9 endpoints run `AuthController.requireAuth`, `AuthController.requirePermission(USER_PERMISSIONS.menu)`, and `MenuConfigController.requireMenuConfig`, passing `c.get("menuConfig").id` into `MenuCategoryService` (static paths `/bulk`, `/delete`, `/reorder` registered before `/:id`):
    - `GET /api/:clientPath/admin/menu/categories` → `200 MenuCategoryDto[]`
    - `GET /api/:clientPath/admin/menu/categories/:id` → `200 MenuCategoryDto`
    - `POST /api/:clientPath/admin/menu/categories` → `200 MenuCategoryDto`
    - `POST /api/:clientPath/admin/menu/categories/bulk` → `200 MenuCategoryDto[]`
    - `PATCH /api/:clientPath/admin/menu/categories/:id` → `200 MenuCategoryDto`
    - `PATCH /api/:clientPath/admin/menu/categories/bulk` → `200 MenuCategoryDto[]`
    - `DELETE /api/:clientPath/admin/menu/categories/:id` → `204`
    - `POST /api/:clientPath/admin/menu/categories/delete` → `200 { deleted: number }`
    - `POST /api/:clientPath/admin/menu/categories/reorder` → `204` (exact permutation of all tenant category IDs; `[]` is a `204` no-op when the tenant has 0 categories).

### D.7.4 — Menu Add-ons (`dtos/write/addons.ts`, `errors/addons.ts`, `services/addons.ts`, `controllers/addons.ts`)

Manages menu-level bilingual add-ons (`nameEn`, `nameAr`, `price`, `isAvailable`) for both the admin dashboard and bulk seeding. Unlike categories, `menu_addons` intentionally has **no `sortOrder` / no `reorder` route** (ordered by `asc(id)`; per-product add-on ordering lives on `menu_product_addons.sortOrder`).

- **DTOs & Errors (`dtos/read/addons.ts`, `dtos/write/addons.ts`, `errors/addons.ts`):**
  - Read: `MenuAddonDto` (`{ id, name: { en, ar }, price, isAvailable }`).
  - Write schemas (all `.strict()`, reusing `MENU_ADDON_LIMITS.name` `1..120` via `safeString` with trim + `\0` guard, `price` via `nonNegativeInt()` `0..2_147_483_647`, `isAvailable` boolean defaulting to `true` on create; only endpoint schemas and inferred types exported): `createMenuAddonInputSchema`, `createManyMenuAddonsInputSchema` (`1..100` items), `updateMenuAddonInputSchema` (at least one of `nameEn | nameAr | price | isAvailable`), `updateManyMenuAddonsInputSchema` (`1..100` items with unique positive PG `int32` `id`s), plus shared `idParamSchema` and `deleteIdsInputSchema`.
  - `MenuAddonErrors`: `ADDON_NOT_FOUND` (404), `ADDON_NAME_TAKEN` (409). (`MENU_NOT_FOUND` is owned by `MenuConfigController.requireMenuConfig`.)
  - `MenuAddonFieldErrors` + `MENU_ADDON_FIELD_ERROR_MAP`: `NAME_EN_REQUIRED` / `TOO_SHORT` / `TOO_LONG`, `NAME_AR_REQUIRED` / `TOO_SHORT` / `TOO_LONG`, `PRICE_REQUIRED`, `PRICE_INVALID`, `IS_AVAILABLE_INVALID`, `NO_IDS_PROVIDED`, `TOO_MANY_IDS`, `INVALID_IDS`, `INVALID_INPUT`.
- **Service (`services/addons.ts` — `MenuAddonService`):**
  - Every method takes integer `configId: number` directly (from `MenuConfigController.requireMenuConfig`).
  - **Uniqueness:** independent case/trim-insensitive checks on `nameEn` and `nameAr` (`ix_menu_addons_name_en`, `ix_menu_addons_name_ar`). Single `update` skips `isNameTaken` when only `price` / `isAvailable` changed; `updateMany` validates the full final state across all tenant add-ons and runs `stageConflictingNames` only on entries whose names change (supporting 2-way swaps, N-way chain shifts, and mixed price-only patches in one transaction).
  - **Cascading delete:** `delete` and `deleteMany` delete directly from `menu_addons`; Postgres `fk_menu_product_addons_addon` (`ON DELETE CASCADE`) automatically removes linked `menu_product_addons` rows while keeping products intact.
  - **Cache invalidation hygiene:** `MenuConfigRepository.touch(configId, tx)` runs on real writes and is skipped on no-op updates and zero-match `deleteMany` (`{ deleted: 0 }`).
- **Controller (`controllers/addons.ts` — `MenuAddonController`):**
  - All 8 endpoints run `AuthController.requireAuth`, `AuthController.requirePermission(USER_PERMISSIONS.menu)`, and `MenuConfigController.requireMenuConfig`, passing `c.get("menuConfig").id` into `MenuAddonService` (static paths `/bulk`, `/delete` registered before `/:id`):
    - `GET /api/:clientPath/admin/menu/addons` → `200 MenuAddonDto[]`
    - `GET /api/:clientPath/admin/menu/addons/:id` → `200 MenuAddonDto`
    - `POST /api/:clientPath/admin/menu/addons` → `200 MenuAddonDto`
    - `POST /api/:clientPath/admin/menu/addons/bulk` → `200 MenuAddonDto[]`
    - `PATCH /api/:clientPath/admin/menu/addons/:id` → `200 MenuAddonDto`
    - `PATCH /api/:clientPath/admin/menu/addons/bulk` → `200 MenuAddonDto[]`
    - `DELETE /api/:clientPath/admin/menu/addons/:id` → `204`
    - `POST /api/:clientPath/admin/menu/addons/delete` → `200 { deleted: number }`.

### D.7.5 — Menu Products (`dtos/write/products.ts`, `errors/products.ts`, `services/products.ts`, `controllers/products.ts`)

Coordinates one business resource spanning **4 relational tables** (`menu_products` anchor + `menu_product_prices`, `menu_product_addons`, `menu_product_related`) and **Cloudflare R2 product images**, keeping `services/` flat by encapsulating each concern in an unexported static class inside `services/products.ts` alongside `MenuProductService`:

- **DTOs & Errors (`dtos/read/products.ts`, `dtos/write/products.ts`, `errors/products.ts`):**
  - Read: `MenuProductDto` (`id`, nullable `categoryId`, `name`, `description`, nullable `image: string | null`, `isAvailable`, nullable `badge: "new" | "top" | null`, `sortOrder`, and ordered `prices`, `addons`, `related` sub-arrays).
  - Write (`dtos/write/products.ts` — all `.strict()`, internal field/relation schemas unexported, exported types grouped at bottom under `Products`, `Prices`, `Add-ons`):
    - `listMenuProductsQuerySchema`: optional `categoryId` (`"null"` → `null` for uncategorized `"No category"`, or positive PG `int32`).
    - `createMenuProductInputSchema` / `createManyMenuProductsInputSchema` (`1..100` items): validates `nameEn`/`nameAr` (`1..120`), `descriptionEn`/`descriptionAr` (`0..2000`), `categoryId` (nullable), `isAvailable` (default `true`), `badge` (`"new" | "top" | null`), `prices` (`1..100` items; enforces `discount <= price`, paired `(nameEn === null) === (nameAr === null)` with blank strings normalized to `null`, and `hasValidPriceLabeling` — either **1 single unlabeled price** or **1+ uniquely named sizes**), `addons` (`0..100` unique `addonId`s with `isBaristaWay` boolean), and `related` (`0..100` unique target product IDs).
    - `updateMenuProductInputSchema` / `updateManyMenuProductsInputSchema` (`1..100` items): partial patch requiring at least one scalar or relation field; `prices` accepts optional existing `id`s (unique within the list) for in-place updates alongside new size rows.
    - `reorderMenuProductsInputSchema`: `{ categoryId: number | null, ids: uniquePositiveIds() }`.
  - `MenuProductErrors`: `PRODUCT_NOT_FOUND` (404), `CATEGORY_NOT_FOUND` (404), `PRICE_NOT_FOUND` (404), `ADDON_NOT_FOUND` (404), `RELATED_PRODUCT_NOT_FOUND` (404), `CANNOT_RELATE_SELF` (400), `INVALID_IDS` (400). (`MENU_NOT_FOUND` is owned by `MenuConfigController.requireMenuConfig`.)
  - `MenuProductFieldErrors` + `MENU_PRODUCT_FIELD_ERROR_MAP`: maps all scalar fields, nested `prices`/`addons`/`related` issues (`PRICES_INVALID`, `ADDONS_INVALID`, `RELATED_INVALID`), multipart `file` issues (`IMAGE_REQUIRED`, `IMAGE_INVALID_TYPE`, `413 GLOBAL_PAYLOAD_TOO_LARGE`), and bulk `ids` issues.
- **Modular Service Architecture (`services/products.ts` — `MenuProductService` + 5 compact unexported classes):**
  - **`ProductAssembler`** (overloaded `groupByProduct`, `assemble`): pure in-memory assembly of all 4 model tables into `MenuProductDto[]` (no DB queries).
  - **`ProductPrices`** (`validateIds`, `sync`, plus single-responsibility `private static` helpers `loadCurrent`, `collectDeletes`, `collectUpdates`, `collectInserts`, `buildPatch`, `applyDeletes`, `applyUpdates`): validates pure `{ productId, priceIds }` pairs (`404 PRICE_NOT_FOUND`); `sync(..., { isNew })` handles both create (`0` `SELECT`s, 1 batch `insertMany`) and update (`loadCurrent` → `applyDeletes` → `applyUpdates` → batched `insertMany` protecting `ix_menu_product_prices_single_unlabeled` → refresh once only if changed).
  - **`ProductAddons`** (`validateOwnership`, `sync`, plus `private static` helpers `loadCurrent`, `collectDeletes`, `collectUpdates`, `collectInserts`, `buildPatch`, `applyDeletes`, `applyUpdates`): validates `addonId` ownership (`404 ADDON_NOT_FOUND`) and runs the exact same modular `sync` pipeline.
  - **`ProductRelated`** (`validateNoSelf`, `validateTargets`, `sync`, plus `private static` helpers `loadCurrent`, `collectDeletes`, `collectInserts`, `collectReorders`, `applyDeletes`, `applyReorders`): validates self-links (`400 CANNOT_RELATE_SELF`) and targets (`404 RELATED_PRODUCT_NOT_FOUND`), then runs `applyDeletes` → batched `insertMany` → `applyReorders` (`update` for 1 shifted item, 1-query `reorder` `CASE` for 2+).
  - **`ProductImages`** (`upload`, `deleteKey`, `deleteByUrl`, `deleteManyByUrls`): pure Cloudflare R2 helper over `lib/r2.ts` (no DB queries; `MenuProductService.uploadImage` owns the 4-step verify → R2 upload → DB tx persist with `deleteKey` rollback → post-commit old-image cleanup & parallel read + `ProductAssembler.assemble`).
  - **`MenuProductService`** (public API + shared `private static` helpers `requireProduct`, `assembleOne`, `validateReferences`, `syncRelations`, `validateCategories`, `loadNextSortOrders`, `buildScalarPatch`): `list` & `getById` fetch in parallel and assemble via `ProductAssembler.assemble`; `create` / `update` delegate to `createMany` / `updateMany` sharing `validateReferences` + `syncRelations`; `delete` / `deleteMany` rely on Postgres `ON DELETE CASCADE` and clean up non-null R2 images after commit; skips `MenuConfigRepository.touch` when nothing changed.
- **Controller (`controllers/products.ts` — `MenuProductController`):**
  - All 11 endpoints run `AuthController.requireAuth`, `AuthController.requirePermission(USER_PERMISSIONS.menu)`, and `MenuConfigController.requireMenuConfig` (compressed on `GET /products` in `app.ts`; `POST /:id/image` exempted from the 1 MB global body limit and guarded by `limitBody(5 MB + 64 KB)` accepting a single `file` or `image` multipart field):
    - `GET /api/:clientPath/admin/menu/products[?categoryId=<id|null>]` → `200 MenuProductDto[]`
    - `GET /api/:clientPath/admin/menu/products/:id` → `200 MenuProductDto`
    - `POST /api/:clientPath/admin/menu/products` → `200 MenuProductDto`
    - `POST /api/:clientPath/admin/menu/products/bulk` → `200 MenuProductDto[]`
    - `PATCH /api/:clientPath/admin/menu/products/:id` → `200 MenuProductDto`
    - `PATCH /api/:clientPath/admin/menu/products/bulk` → `200 MenuProductDto[]`
    - `DELETE /api/:clientPath/admin/menu/products/:id` → `204`
    - `POST /api/:clientPath/admin/menu/products/delete` → `200 { deleted: number }`
    - `POST /api/:clientPath/admin/menu/products/reorder` → `204`
    - `POST /api/:clientPath/admin/menu/products/:id/image` → `200 MenuProductDto`
    - `DELETE /api/:clientPath/admin/menu/products/:id/image` → `204`.

### D.7.6 — Menu Signatures (`dtos/write/signatures.ts`, `errors/signatures.ts`, `services/signatures.ts`, `controllers/signatures.ts`)

Manages ordered featured/signature product highlights (`menu_signatures`), keyed by `productId` (each product can appear at most once via `ix_menu_signatures_product` and cascades automatically on product deletion via `fk_menu_signatures_product`).

- **DTOs & Errors (`dtos/read/signatures.ts`, `dtos/write/signatures.ts`, `errors/signatures.ts`):**
  - Read: `MenuSignatureDto` (`{ id, productId, sortOrder }`).
  - Write schemas (all `.strict()`, reusing `positiveInt()`, `numericParam()`, `uniquePositiveIds()`, `MAX_BULK_ITEMS = 100`): `signatureProductParamSchema`, `addMenuSignatureInputSchema` (`{ productId }`), `addManyMenuSignaturesInputSchema` (`{ productIds: 1..100 unique }`), `deleteMenuSignaturesInputSchema` (`{ productIds: 1..100 }` deduplicated), `reorderMenuSignaturesInputSchema` (`{ productIds }`).
  - `MenuSignatureErrors`: `PRODUCT_NOT_FOUND` (404), `SIGNATURE_NOT_FOUND` (404), `SIGNATURE_ALREADY_EXISTS` (409), `INVALID_IDS` (400). (`MENU_NOT_FOUND` is owned by `MenuConfigController.requireMenuConfig`.)
  - `MenuSignatureFieldErrors` + `MENU_SIGNATURE_FIELD_ERROR_MAP`: `PRODUCT_ID_INVALID`, `NO_IDS_PROVIDED`, `TOO_MANY_IDS`, `INVALID_INPUT` (plus `INVALID_IDS` on malformed/duplicate `productIds`).
- **Service (`services/signatures.ts` — `MenuSignatureService`):**
  - Every method takes integer `configId: number` directly (from `MenuConfigController.requireMenuConfig`).
  - `create` delegates to `createMany`; verifies product existence in `configId` (`MenuProductRepository.exists`, single/bulk overload → `404 PRODUCT_NOT_FOUND`) and rejects duplicates (`MenuSignatureRepository.exists` for single, `list` for bulk → `409 SIGNATURE_ALREADY_EXISTS`), then appends from `nextSortOrder` via `insertMany`.
  - `delete` removes by `productId` (`404 SIGNATURE_NOT_FOUND`); `deleteMany(configId, productIds)` is idempotent (`{ deleted: number }`, skipping `MenuConfigRepository.touch` when `deleted === 0`).
  - `reorder` validates exact permutation of all tenant signature `productIds` (`400 INVALID_IDS`), skips `reorder` + `touch` when already ordered (including `[]` on 0 signatures).
- **Controller (`controllers/signatures.ts` — `MenuSignatureController`):**
  - All 6 endpoints run `AuthController.requireAuth`, `AuthController.requirePermission(USER_PERMISSIONS.menu)`, and `MenuConfigController.requireMenuConfig`, passing `c.get("menuConfig").id` (static paths `/bulk`, `/delete`, `/reorder` registered before `/:productId`):
    - `GET /api/:clientPath/admin/menu/signatures` → `200 MenuSignatureDto[]`
    - `POST /api/:clientPath/admin/menu/signatures` → `200 MenuSignatureDto`
    - `POST /api/:clientPath/admin/menu/signatures/bulk` → `200 MenuSignatureDto[]`
    - `DELETE /api/:clientPath/admin/menu/signatures/:productId` → `204`
    - `POST /api/:clientPath/admin/menu/signatures/delete` → `200 { deleted: number }`
    - `POST /api/:clientPath/admin/menu/signatures/reorder` → `204`.

### D.7.7 — Menu Popup (`dtos/write/popup.ts`, `errors/popup.ts`, `services/popup.ts`, `controllers/popup.ts`)

Manages each menu's optional 1:1 promotional popup (`menu_popups`) and its Cloudflare R2 banner image. Enforces Postgres invariant `ck_menu_popups_enabled_requires_image` (`NOT enabled OR image IS NOT NULL`).

- **DTOs & Errors (`dtos/read/popup.ts`, `dtos/write/popup.ts`, `errors/popup.ts`):**
  - Read: `MenuPopupDto` (`{ enabled, image: string | null, targetUrl: string | null, delaySeconds }`), or `null` when no popup row exists yet.
  - Write (`dtos/write/popup.ts` — `.strict()`, internal `menuPopupTargetUrlSchema` unexported): `updateMenuPopupInputSchema` (at least one of `enabled`, `targetUrl` trimmed `<= 500` with `http:`/`https:` validation and blank-to-`null` normalization, or `delaySeconds` `nonNegativeInt()`), plus shared `imageUploadInputSchema`.
  - `MenuPopupErrors`: `POPUP_IMAGE_REQUIRED` (400). (`MENU_NOT_FOUND` is owned by `MenuConfigController.requireMenuConfig`.)
  - `MenuPopupFieldErrors` + `MENU_POPUP_FIELD_ERROR_MAP`: `ENABLED_INVALID`, `TARGET_URL_TOO_LONG`, `TARGET_URL_INVALID`, `DELAY_SECONDS_INVALID`, `IMAGE_REQUIRED`, `IMAGE_INVALID_TYPE`, `INVALID_INPUT` (plus `413 GLOBAL_PAYLOAD_TOO_LARGE` on oversized uploads).
- **Service (`services/popup.ts` — `MenuPopupService` + pure `PopupImages`):**
  - **`PopupImages`** (`upload`, `deleteKey`, `deleteByUrl`): pure R2 helper matching `ProductImages` (`${clientId}/popup-${shortUuid}.${ext}` immutable keys, `logger.warn` on cleanup failures, no DB coupling).
  - **`MenuPopupService`** (`get`, `update`, `delete`, `uploadImage`, `deleteImage`, `private buildPatch`):
    - `update` upserts on first write (defaulting `enabled: false`, `image: null`, `targetUrl: null`, `delaySeconds: 1`), rejects `enabled: true` when `image === null` (`400 POPUP_IMAGE_REQUIRED`), and skips `MenuConfigRepository.touch` on no-op patches.
    - `uploadImage` runs the straight-line R2 flow (upload → upsert/update in Postgres transaction with `MenuConfigRepository.exists` check and `PopupImages.deleteKey` rollback on error → delete replaced R2 key after commit).
    - `deleteImage` atomically clears `{ image: null, enabled: false }` to preserve `ck_menu_popups_enabled_requires_image`, skips writes/R2 when already absent/null; `delete` idempotently removes the popup row + cleans up its R2 image after commit.
- **Controller (`controllers/popup.ts` — `MenuPopupController`):**
  - All 5 endpoints run `AuthController.requireAuth`, `AuthController.requirePermission(USER_PERMISSIONS.menu)`, and `MenuConfigController.requireMenuConfig` (`POST /popup/image` exempted from the 1 MB global limit in `app.ts` and guarded by `limitBody(5 MB + 64 KB)`):
    - `GET /api/:clientPath/admin/menu/popup` → `200 MenuPopupDto | null`
    - `PATCH /api/:clientPath/admin/menu/popup` → `200 MenuPopupDto`
    - `DELETE /api/:clientPath/admin/menu/popup` → `204`
    - `POST /api/:clientPath/admin/menu/popup/image` → `200 MenuPopupDto`
    - `DELETE /api/:clientPath/admin/menu/popup/image` → `204`.

### D.7.8 — Menu Pairings (`dtos/write/pairings.ts`, `errors/pairings.ts`, `services/pairings.ts`, `controllers/pairings.ts`)

Manages multi-product bundles/combos across two tables (`menu_pairings` + `menu_pairing_items`) with computed `final = price - discount`, localized names, availability, and ordered product quantities (total bundle quantity `>= 2`, unique `productId` per pairing, cascade cleanup via `fk_menu_pairing_items_pairing` and `fk_menu_pairing_items_product`).

- **DTOs & Errors (`dtos/read/pairings.ts`, `dtos/write/pairings.ts`, `errors/pairings.ts`):**
  - Read: `MenuPairingDto` (`{ id, name: { en, ar }, items: MenuPairingItemDto[], price, discount, final, isAvailable, sortOrder }`), where `MenuPairingItemDto` is `{ id, productId, quantity, sortOrder }`.
  - Write (`dtos/write/pairings.ts` — all `.strict()`, internal item/update-item schemas unexported, all input types exported at file bottom):
    - `createMenuPairingInputSchema`: `nameEn` & `nameAr` (`1..120`), `price` (`nonNegativeInt()`), `discount` (`z.int().min(0).max(PG_INT_MAX)`, default `0`, `<= price`), `isAvailable` (boolean, default `true`), `items` (`1..100` unique `productId`s, each `quantity >= 1`, default `1`, total quantity `>= 2`).
    - `createManyMenuPairingsInputSchema`, `updateMenuPairingInputSchema` (at least one field; cross-field `discount <= price` check), `updateManyMenuPairingsInputSchema` (`1..100` unique `id`s), `reorderMenuPairingsInputSchema` (`{ ids }`), plus shared `idParamSchema` and `deleteIdsInputSchema`.
  - `MenuPairingErrors`: `PAIRING_NOT_FOUND` (404), `PRODUCT_NOT_FOUND` (404), `DISCOUNT_EXCEEDS_PRICE` (400), `INVALID_IDS` (400). (`MENU_NOT_FOUND` is owned by `MenuConfigController.requireMenuConfig`.)
  - `MenuPairingFieldErrors` + `MENU_PAIRING_FIELD_ERROR_MAP`: `NAME_EN_*`, `NAME_AR_*`, `PRICE_REQUIRED`, `PRICE_INVALID`, `DISCOUNT_INVALID`, `IS_AVAILABLE_INVALID`, `ITEMS_INVALID`, `NO_IDS_PROVIDED`, `TOO_MANY_IDS`, `INVALID_INPUT` (plus `DISCOUNT_EXCEEDS_PRICE` and `INVALID_IDS`).
- **Service (`services/pairings.ts` — `MenuPairingService` + `PairingAssembler` + `PairingItems`):**
  - **`PairingAssembler`** (pure in-memory, zero DB queries): overloaded `groupByPairing(rows)` / `groupByPairing(rows, mapRow)` + `assemble(pairings, items)`.
  - **`PairingItems`**: `validateProducts` (single `MenuProductRepository.exists` check for tenant scope → `404 PRODUCT_NOT_FOUND`) + modular batch `sync(configId, entries, { isNew }, tx)` backed by `private static` helpers (`loadCurrent`, `collectDeletes`, `collectUpdates`, `collectInserts`, `buildPatch`, `applyDeletes`, `applyUpdates`) — zero SELECTs on `isNew: true`, single tenant load on bulk updates, zero N+1s while keeping `MenuPairingItemRepository` strictly pairing-scoped.
  - **`MenuPairingService`** (`list`, `getById`, `create`, `createMany`, `update`, `updateMany`, `delete`, `deleteMany`, `reorder`, plus `private static` `validatePricing` and `buildScalarPatch`):
    - `create`/`update` delegate to `createMany`/`updateMany`; `updateMany` checks cross-field `nextDiscount <= nextPrice` against existing rows (`400 DISCOUNT_EXCEEDS_PRICE`), diffs scalar patches + child items, and skips `MenuConfigRepository.touch` on no-ops.
    - `deleteMany` returns `{ deleted: number }` (idempotent, skips `touch` when `deleted === 0`); `reorder` verifies exact tenant pairing ID permutation (`400 INVALID_IDS`) and skips writes/`touch` when already ordered.
- **Controller (`controllers/pairings.ts` — `MenuPairingController`):**
  - All 9 endpoints run `AuthController.requireAuth`, `AuthController.requirePermission(USER_PERMISSIONS.menu)`, and `MenuConfigController.requireMenuConfig`, passing `c.get("menuConfig").id` (static routes `/bulk`, `/delete`, `/reorder` registered before `/:id`):
    - `GET /api/:clientPath/admin/menu/pairings` → `200 MenuPairingDto[]`
    - `GET /api/:clientPath/admin/menu/pairings/:id` → `200 MenuPairingDto`
    - `POST /api/:clientPath/admin/menu/pairings` → `200 MenuPairingDto`
    - `POST /api/:clientPath/admin/menu/pairings/bulk` → `200 MenuPairingDto[]`
    - `PATCH /api/:clientPath/admin/menu/pairings/bulk` → `200 MenuPairingDto[]`
    - `POST /api/:clientPath/admin/menu/pairings/delete` → `200 { deleted: number }`
    - `POST /api/:clientPath/admin/menu/pairings/reorder` → `204`
    - `PATCH /api/:clientPath/admin/menu/pairings/:id` → `200 MenuPairingDto`
    - `DELETE /api/:clientPath/admin/menu/pairings/:id` → `204`.

### D.7.9 — Menu Spreadsheet Export & Bulk Sync (`scripts/menu/`)

Provides fast operator onboarding and bulk editing via styled `.xlsx` workbooks (compatible with Excel & Google Sheets, powered by zero-dependency `@cj-tech-master/excelts`). Organized as a modular subfolder with strict single-responsibility files:

- **`scripts/menu/sheet.ts` (`MenuWorkbook`):** Pure workbook schema, styling, and `.xlsx` I/O — zero business logic and zero mock data (`template` outputs a blank, pre-styled workbook ready to fill):
  - **10 relational tabs** color-coded by domain group (Catalogs teal: `Categories`, `Addons`; Products blue: `Products`, `ProductPrices`, `ProductAddons`, `ProductRelated`; Marketing terracotta: `Signatures`, `Pairings`, `PairingItems`, `Popup`), with frozen headers, auto-filters, zebra striping, integer formatting, and RTL right-aligned Arabic columns.
  - **Hidden muted `id` columns** (`hidden: true`, soft gray fill/italic text) on `Categories`, `Addons`, `Products`, and `Pairings` so operators don't edit system IDs accidentally.
  - **Native in-cell checkboxes** (`{ checkbox: boolean }`) on `Addons.isAvailable`, `Products.isAvailable`, `ProductAddons.isBaristaWay`, `Pairings.isAvailable`, and `Popup.enabled` (blank template rows default `isAvailable` checked and `isBaristaWay`/`enabled` unchecked; unused template rows are ignored automatically on read).
  - **Live dropdown validations** across rows `2..500`: `Products.category` (`Categories!$B$2:$B$500`), `Products.badge` (`"new,top"`), `ProductPrices.product` / `ProductAddons.product` / `ProductRelated.product` / `ProductRelated.relatedProduct` / `Signatures.product` / `PairingItems.product` (`Products!$C$2:$C$500`), `ProductAddons.addon` (`Addons!$B$2:$B$500`), and `PairingItems.pairing` (`Pairings!$B$2:$B$500`).
- **`scripts/menu/mapper.ts` (`MenuSheetMapper`):** Pure in-memory conversion between read DTOs (`ExportableMenuData`) and `MenuSheetData` (auto-disambiguating duplicate product/pairing names as `Category / Product` or `#id`), plus existing price ID matching and diff equality helpers shared by export and import.
- **`scripts/menu/export.ts` (`MenuExporter`):** Loads the client's current menu in parallel through `Menu*Service`, maps via `MenuSheetMapper.toSheetData`, and writes via `MenuWorkbook.write`.
- **`scripts/menu/import.ts` (`MenuImporter`):** Service-backed diff planner & executor:
  - **Architectural decision (Service + Write DTO layer, NOT raw repos or HTTP `fetch`):** Calls the existing `Menu*Service` methods directly in-process and validates every row upfront against the real Zod write DTO schemas (`createMenuCategoryInputSchema`, `createMenuAddonInputSchema`, `createMenuProductInputSchema`, `createMenuPairingInputSchema`, `updateMenuPopupInputSchema`, `imageUploadInputSchema`). Preserves 100% API parity (validation, R2 image lifecycle, `menu_config.updated_at` bumps) while running offline without a server or JWT and working on **inactive** clients during onboarding.
  - **Fail-fast planning (`buildPlan`):** Validates all 10 tabs, IDs, cross-tab refs, Zod schemas, popup `enabled ⇒ image`, and local image files (`<= 5 MB`, allowed MIME, resolved relative to the `.xlsx` file) before any DB write; gates any row deletion or image clear behind `--yes` (`exit 207`).
  - **Collision-free ordered execution (`executePlan`):** Deletes removed rows leaf-to-parent (`Pairings` → `Products` → `Addons` → `Categories`), syncs `Categories` & `Addons` (reusing `stageConflictingNames` on swaps), runs 2-pass `Products` sync (Pass 1 scalars/prices/addons → Pass 2 `related`, per-category `reorder`, local R2 image uploads/deletes), syncs `Signatures` & `Pairings`, and syncs `Popup` (uploading local image before `update` so `enabled: true` satisfies `ck_menu_popups_enabled_requires_image`). All bulk calls are chunked at `MAX_BULK_ITEMS` (`100`).
- **`scripts/menu/index.ts`:** Thin CLI entrypoint wired to `npm run script:menu -- <command>`.
