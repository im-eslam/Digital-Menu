# Backend decisions

Decision log, derived from the code in `Proj/backend/`. Paths are relative to `Proj/backend/`. Reference: [backend.md](backend.md).
"Rationale not documented in code." means no comment, JSDoc, or SQL states a reason.

Changes to `routes/auth/` or `routes/users/` need a new decision entry before they land.

## Errors, validation, config

### D-1: Expected failures are returned values, not exceptions

- **Decision:** Services return `Result<T>` (or `Outcome<T, Reason>` for non-HTTP code) instead of throwing for expected failures.
- **Why:** Rationale not documented in code.
- **Where:** `common/returns.ts` (`Result`, `Outcome`); every `routes/*/service.ts`.
- **Consequence:** Throwing instead would skip `handleResult` and surface as `GLOBAL_SERVER_ERROR` (500) via `app.onError`.

### D-2: One place maps error category to HTTP status; body is only `{ errorCode }`

- **Decision:** `handleResult` maps `AppError.type` to a status through `HTTP_ERROR_STATUS` and returns `{ errorCode }`; `undefined` success becomes 204.
- **Why:** Rationale not documented in code.
- **Where:** `common/http.ts` (`HTTP_ERROR_STATUS`, `handleResult`).
- **Consequence:** A new error category without an entry in the map fails type-checking; success bodies of `undefined` change from 204 to 200.

### D-3: Error causes are logged, never returned

- **Decision:** `cause` goes to the logger (`error` level for status >= 500, `warn` otherwise) and is not part of the response.
- **Why:** Rationale not documented in code.
- **Where:** `common/http.ts` (`logError`).
- **Consequence:** Returning causes would leak internals such as user ids and client paths used in cause strings.

### D-4: Validation reports only the first issue, mapped per feature

- **Decision:** `parseInput` maps the first Zod issue (`path[0]` + `code`) through a per-feature `FieldErrorMap`, else a fallback `INVALID_INPUT`.
- **Why:** Rationale not documented in code.
- **Where:** `common/validation.ts` (`parseInput`); `routes/*/errors.ts` (`*_FIELD_ERROR_MAP`).
- **Consequence:** Unmapped field/code pairs (for example `name` with a non-string) answer `INVALID_INPUT`, not a field code.

### D-5: Write DTOs reject unknown keys

- **Decision:** Create/update/delete write schemas use `.strict()`; the two user update schemas also require at least one field.
- **Why:** Rationale not documented in code.
- **Where:** `routes/users/dtos/user-write-dto.ts`; `routes/reviews/dtos/review-write-dto.ts` (`createReviewInputSchema`, `deleteReviewsInputSchema`).
- **Consequence:** Without it, a client could send `isMaster`/`permissions` keys that are ignored silently instead of rejected with `INVALID_INPUT`.

### D-6: Environment is validated when `lib/env.ts` is first imported

- **Decision:** `envSchema.safeParse(process.env)` throws `Invalid environment configuration` listing every bad variable.
- **Why:** Rationale not documented in code.
- **Where:** `lib/env.ts` (`envSchema`, `env`).
- **Consequence:** Server, `drizzle.config.ts`, and every script refuse to start with a missing required variable.

### D-7: Logger redacts secret fields

- **Decision:** pino `redact` censors 8 secret field names (`password`, `token`, `authorization`, `cookie`, ...), top level and one level deep.
- **Why:** Rationale not documented in code.
- **Where:** `lib/logger.ts` (`SECRET_FIELDS`).
- **Consequence:** A new secret field name that is not added to the list is logged in clear text.

## Authentication

### D-8: Stateless HS256 JWT, 2 hours, payload `{ userId, clientId }`

- **Decision:** `issueToken` signs `userId`, `clientId` (nullable), and `exp = now + 7200s` with `JWT_SECRET`.
- **Why:** Rationale not documented in code.
- **Where:** `lib/token.ts` (`TOKEN_TTL_SECONDS`, `issueToken`, `authenticateToken`).
- **Consequence:** No server-side revocation exists; a token stays valid until `exp` unless the user is deleted (see D-10).

### D-9: Token payload is re-validated and failures collapse to two outcomes

- **Decision:** After signature check the payload is parsed with Zod; only an expired token yields `TOKEN_EXPIRED`, everything else yields `UNAUTHORIZED`.
- **Why:** Rationale not documented in code.
- **Where:** `lib/token.ts` (`tokenPayloadSchema`); `routes/auth/service.ts` (`decodeToken`).
- **Consequence:** Clients cannot distinguish malformed, forged, and missing tokens.

### D-10: The user row is reloaded from the database on every authenticated request

- **Decision:** `authenticate` calls `loadTokenUser(userId)`; the token supplies identity only, not permissions or master status.
- **Why:** Rationale not documented in code (the failure cause reads "user not found or deleted").
- **Where:** `routes/auth/service.ts` (`loadTokenUser`, `AuthService.authenticate`).
- **Consequence:** Permission changes and deletions take effect immediately; caching claims in the token would make them stale for up to 2 hours.

### D-11: A tenant token must match the user's client and the URL's client

- **Decision:** Non-master users fail with `UNAUTHORIZED` unless `user.clientId === token.clientId` and the `:clientPath` client has the same id.
- **Why:** Rationale not documented in code (failure cause strings say "scope mismatch").
- **Where:** `routes/auth/service.ts` (`AuthService.authenticate`).
- **Consequence:** Removing it lets a tenant token be replayed against another client's `/admin/*` routes.

### D-12: Inactive clients lock out tenant users on every request; master is exempt

- **Decision:** `authenticate` returns `CLIENT_INACTIVE` for non-master users of an inactive client, and never checks `isActive` for master.
- **Why:** Rationale not documented in code.
- **Where:** `routes/auth/service.ts` (`AuthService.authenticate`, `AuthService.login`).
- **Consequence:** `clients disable` takes effect immediately for tenant users without token revocation; master can still reach a disabled client.

### D-13: `/admin/me` uses a client-optional authentication variant

- **Decision:** `requireUser` calls `authenticate` with `requireClient: false`, so master with an unknown `:clientPath` still resolves (`clientId: null`).
- **Why:** Rationale not documented in code.
- **Where:** `routes/auth/controller.ts` (`requireUser`); `routes/auth/service.ts` (`authenticate` overloads).
- **Consequence:** Using `requireAuth` on `/me` would return `CLIENT_NOT_FOUND` for master on a client path that does not exist.

### D-14: Login always spends one bcrypt comparison

- **Decision:** `verifyPassword` compares against `DUMMY_HASH` when no stored hash exists.
- **Why:** The constant's seed string is `timing-guard-placeholder`; no comment beyond that.
- **Where:** `lib/password.ts` (`DUMMY_HASH`, `verifyPassword`); `routes/auth/service.ts` (`login`).
- **Consequence:** Unknown usernames would answer measurably faster than wrong passwords.

### D-15: Login checks credentials before client status

- **Decision:** `CLIENT_INACTIVE` is returned only after the password matched; unknown user or bad password is always `INVALID_CREDENTIALS`.
- **Why:** Rationale: owner to confirm.
- **Where:** `routes/auth/service.ts` (`AuthService.login`).
- **Consequence:** Reversing it tells anyone, without a password, whether a client path exists and is disabled.

### D-17: Login password is only length-bounded at 1..72

- **Decision:** `loginInputSchema.password` is `min(1).max(72)` while create/update use `min(10).max(72)`.
- **Why:** Rationale not documented in code.
- **Where:** `routes/auth/dtos/auth-write-dto.ts`; `routes/users/dtos/user-write-dto.ts` (`userPasswordSchema`).
- **Consequence:** Applying the 10-character minimum to login would return validation errors instead of `INVALID_CREDENTIALS` for short passwords.

### D-19: Rate limits on the two public write endpoints, keyed by IP

- **Decision:** Login 10 requests per 15 min; public review create 10 per 10 min; key is the client IP; draft-7 headers.
- **Why:** Rationale not documented in code.
- **Where:** `middleware/rate-limiter.ts` (`rateLimit`); `routes/auth/controller.ts`; `routes/reviews/controller.ts`.
- **Consequence:** Removing them opens password guessing and review spam; each limiter has its own counter.

### D-20: Forwarded IP is used only when `TRUST_PROXY` is true, and only its last entry

- **Decision:** `clientIp` reads the last `x-forwarded-for` element when `env.trustProxy`, else the socket address.
- **Why:** Rationale not documented in code.
- **Where:** `middleware/rate-limiter.ts` (`clientIp`); `lib/env.ts` (`TRUST_PROXY`).
- **Consequence:** Enabling `TRUST_PROXY` without a proxy lets callers pick their own rate-limit key.

## Permissions and users

### D-21: Permissions are a bitmask; master bypasses every check

- **Decision:** `hasPermissions` is `isMaster || (permissions & required) === required` with bits `reviews=1`, `menu=2`, `manageUsers=4`.
- **Why:** Rationale not documented in code.
- **Where:** `models/users.ts` (`USER_PERMISSIONS`, `ALL_USER_PERMISSIONS`); `routes/auth/service.ts` (`hasPermissions`).
- **Consequence:** Renumbering bits changes the meaning of stored `users.permissions` values and the CHECK range (see D-43).

### D-22: Actors can only grant, modify, or delete permissions they hold

- **Decision:** `create`, `update`, `delete` call `authorizePermission(actor, <target or granted bits>)`.
- **Why:** Rationale: owner to confirm.
- **Where:** `routes/users/service.ts` (`UsersService.create`, `update`, `delete`).
- **Consequence:** Without it, a tenant user with `manageUsers` could mint or edit users with more permissions than their own.

### D-23: `/admin/users/:id` cannot target oneself

- **Decision:** `update` and `delete` fail with `CANNOT_UPDATE_SELF` / `CANNOT_DELETE_SELF` when the target is the actor.
- **Why:** Rationale: owner to confirm.
- **Where:** `routes/users/service.ts` (`update`, `delete`).
- **Consequence:** A user could change their own permissions or delete themselves through the management route.

### D-24: Self-service edits cannot change permissions; password change needs the current password

- **Decision:** `updateProfileInputSchema` has no `permissions`; changing the password requires `currentPassword`, verified before username availability.
- **Why:** Rationale: owner to confirm.
- **Where:** `routes/users/dtos/user-write-dto.ts`; `routes/users/service.ts` (`updateProfile`).
- **Consequence:** Allowing `permissions` on `/me` is a privilege-escalation path; skipping the check lets a stolen token change the password.

### D-25: Tenant user routes never return or touch the master

- **Decision:** `getClientUser` rejects rows with another `clientId` or `isMaster`; `listByClient` and scoped `delete` filter on client and `isMaster = false`.
- **Why:** Rationale not documented in code.
- **Where:** `routes/users/service.ts` (`getClientUser`); `repositories/users.ts` (`listByClient`, `delete`, `getByUsername`).
- **Consequence:** Removing the scope lets a tenant admin read, edit, or delete users of other clients or the master.

### D-27: Usernames are trimmed and lowercased on every entry path

- **Decision:** API schema and CLI both apply `.trim().toLowerCase()` before the regex.
- **Why:** Rationale not documented in code.
- **Where:** `routes/users/dtos/user-write-dto.ts` (`userUsernameSchema`); `scripts/users.ts` (`Validate.usernameSchema`).
- **Consequence:** The database accepts mixed case (`USER_LIMITS.username.pattern`), so a row written elsewhere with capitals could not log in.

### D-28: Password bounds 10..72 characters, bcrypt cost 10

- **Decision:** `USER_LIMITS.password` is min 10, max 72; `hashPassword` uses bcryptjs cost 10.
- **Why:** Rationale not documented in code.
- **Where:** `models/users.ts` (`USER_LIMITS`); `lib/password.ts`.
- **Consequence:** API and CLI share `USER_LIMITS`, so changing a bound changes both; hashes use a separate 255-char column.

## Reviews

### D-30: Public review create has a honeypot field

- **Decision:** A non-empty `website` field returns 204 without inserting.
- **Why:** Rationale not documented in code.
- **Where:** `routes/reviews/dtos/review-write-dto.ts` (`createReviewInputSchema`); `routes/reviews/controller.ts` (`create`).
- **Consequence:** Bots that fill every field get a success response and nothing is stored.

### D-31: Every review query is scoped by `client_id`

- **Decision:** All `ReviewRepository` methods take `clientId` and include it in the `WHERE`.
- **Why:** Rationale not documented in code.
- **Where:** `repositories/reviews.ts` (`getById`, `listPage`, `deleteByIds`, `deleteAll`, `buildFilter`).
- **Consequence:** A missing filter lets one client read or delete another client's reviews.

### D-32: Search escapes LIKE wildcards

- **Decision:** `\`, `%`, `_` in the search term are backslash-escaped before building the `ilike` pattern.
- **Why:** Rationale not documented in code.
- **Where:** `repositories/reviews.ts` (`buildFilter`).
- **Consequence:** Without it, `%` or `_` in a search matches arbitrary text.

### D-33: Review inputs reject null bytes and cap sizes

- **Decision:** Text fields refuse `\0`; bulk delete is at most 100 de-duplicated ids; `perPage` max 100; `page` max 10000.
- **Why:** Rationale not documented in code.
- **Where:** `routes/reviews/dtos/review-write-dto.ts`; `models/reviews.ts` (`REVIEW_LIMITS`).
- **Consequence:** Null bytes would reach the database, and unbounded page numbers would allow arbitrarily large offsets.

### D-34: Public review create resolves the client by path and reports its state

- **Decision:** `ReviewsService.create` returns `CLIENT_NOT_FOUND` or `CLIENT_INACTIVE` before inserting.
- **Why:** Rationale not documented in code.
- **Where:** `routes/reviews/service.ts` (`create`).
- **Consequence:** Unauthenticated callers can tell whether a client path exists and is active.

### D-35: Review list order matches its index

- **Decision:** `listPage` orders by `created_at DESC, id DESC`, the same columns as `ix_reviews_client_created`.
- **Why:** Rationale not documented in code.
- **Where:** `repositories/reviews.ts` (`listPage`); `models/reviews.ts` (`ix_reviews_client_created`).
- **Consequence:** Changing the sort without the index makes pagination scan and sort in memory.

## HTTP pipeline

### D-36: Fixed middleware order, 1 MiB base body cap under `/api/*` with route-level overrides

- **Decision:** `requestId` and `secureHeaders` on `*`; CORS, then `limitBody(1 MiB)` on `/api/*`; routes may attach a route-specific `limitBody(...)`,
  and outer `limitBody` yields automatically when a later `limitBody` appears in `c.req.matchedRoutes`.
- **Why:** Keeps `app.ts` free of feature-specific path exceptions while letting image upload routes set `5 MiB + 64 KiB` on their own controllers.
- **Where:** `app.ts`; `middleware/body-limit.ts` (`limitBody`, `BODY_LIMIT_HANDLERS`); `routes/menu/controllers/{products,popup}.ts`.
- **Consequence:** Moving the base limit after routers or bypassing `limitBody` lets handlers read oversized bodies; failures return `GLOBAL_PAYLOAD_TOO_LARGE`.

### D-37: CORS is an allow-list from `CORS_ORIGINS` with credentials

- **Decision:** `cors({ origin: env.corsOrigins, credentials: true, ... })` on `/api/*`, exposing `Retry-After` and `ETag`.
- **Why:** Rationale not documented in code.
- **Where:** `app.ts`; `lib/env.ts` (`CORS_ORIGINS`).
- **Consequence:** An origin missing from the list is blocked by browsers; `Retry-After` would be unreadable to clients without the expose header.

### D-39: All client-scoped routes carry `:clientPath` under `/api`; admin routes use `/admin/`

- **Decision:** Routers are mounted at `/api`; routes use `/:clientPath/admin/...` and public review create uses `/:clientPath/review`.
- **Why:** Rationale not documented in code (the `/admin/` prefix is intentional, per the task).
- **Where:** `app.ts`; `routes/*/controller.ts`.
- **Consequence:** The client for a request is always derived from the URL and then checked against the token (see D-11).

## Schema

### D-41: `ck_users_master_matches_client`: master if and only if `client_id` is NULL

- **Decision:** CHECK `is_master = (client_id IS NULL)`.
- **Why:** Rationale not documented in code.
- **Where:** `models/users.ts` (`ck_users_master_matches_client`); migrations `0013`, `0015`.
- **Consequence:** Tenant rows can never be master and master never has a client; several `isMaster = false` filters rely on it (K-6, K-7).

### D-42: Per-client username uniqueness and a single master via partial unique indexes

- **Decision:** `ix_users_username_per_client` is unique on `(client_id, username)` for tenant rows (`client_id IS NOT NULL`);
  `ix_users_single_master` allows one row where `is_master`.
- **Why:** Rationale: owner to confirm.
- **Where:** `models/users.ts`; migration `0015_admins_to_users.sql`.
- **Consequence:** Removing the second index allows several master users, and `getMaster` (limit 1) would pick one arbitrarily.

### D-43: Permission range is a CHECK derived from `ALL_USER_PERMISSIONS`; master is exempt

- **Decision:** `ck_users_permissions_shape`: `is_master OR permissions BETWEEN 0 AND 7`.
- **Why:** Rationale not documented in code.
- **Where:** `models/users.ts`; migrations `0013` (0..7), `0014` (0..3), `0015` (0..15), `0016` (0..7).
- **Consequence:** The upper bound is baked into SQL at generate time; adding a permission bit requires a new migration or inserts fail.

### D-44: Language is restricted by CHECK to the `LANGUAGES` list

- **Decision:** `ck_users_language` allows only `'en'`, `'ar'`.
- **Why:** Rationale not documented in code.
- **Where:** `models/users.ts` (`LANGUAGES`, `ck_users_language`).
- **Consequence:** A new language needs a migration as well as a code change.

### D-45: Deleting or re-keying a client cascades to its users and reviews

- **Decision:** `users.client_id` and `reviews.client_id` reference `clients.id` with `ON DELETE CASCADE ON UPDATE CASCADE`.
- **Why:** The CLI prints "Deleted ... and all of its data".
- **Where:** `models/users.ts`, `models/reviews.ts`; `scripts/clients.ts` (`remove`).
- **Consequence:** `clients delete` removes all users and reviews for good; `clients edit --id` rewrites FKs but invalidates tenant tokens.

### D-46: Rows are hard-deleted; soft-delete columns were removed

- **Decision:** `reviews.deleted_at/updated_at` dropped in `0003`; `admins.deleted_at` dropped in `0012` after deleting soft-deleted rows.
- **Why:** Rationale: owner to confirm.
- **Where:** `versions/0003_living_gladiator.sql`; `versions/0012_rename_admin_users_to_admins.sql`.
- **Consequence:** Deleted users and reviews cannot be recovered.

### D-47: Internal client `id` and public URL `path` are separate columns

- **Decision:** `clients.id` is the primary key used in FKs; `clients.path` is unique (`ix_clients_path`) and used in URLs.
- **Why:** Rationale not documented in code.
- **Where:** `models/clients.ts`; migration `0011_mighty_magik.sql`; `repositories/clients.ts` (`getByPath`).
- **Consequence:** Renaming a path does not touch FKs; both values can be edited by the CLI.

### D-48: `updated_at` is set by repositories, not by the database

- **Decision:** `UserRepository.update` and `ClientRepository.update` set `updatedAt: new Date()`; there is no trigger.
- **Why:** Rationale not documented in code.
- **Where:** `repositories/users.ts` (`update`); `repositories/clients.ts` (`update`).
- **Consequence:** Writes that bypass these methods leave `updated_at` stale.

## Scripts and migrations

### D-49: Scripts are the only path for master users, clients, and bootstrap

- **Decision:** No HTTP route creates clients or the master user; `POST /admin/users` always inserts `isMaster: false`.
- **Why:** Rationale not documented in code.
- **Where:** `scripts/users.ts` (`masterCreate`, `masterEdit`, `masterRemove`); `scripts/clients.ts`; `routes/users/service.ts` (`create`).
- **Consequence:** Without shell access to the database nobody can create the first master or a client.

### D-50: Destructive CLI commands require `--yes`

- **Decision:** `database reset`, `clients delete`, `users delete`, `users master-delete` exit without acting unless `--yes` is passed.
- **Why:** The usage text says the action is permanent and cannot be undone.
- **Where:** `scripts/database.ts`, `scripts/clients.ts`, `scripts/users.ts` (`main`, `USAGE`).
- **Consequence:** Removing the check makes a typo in a command destroy data.

### D-51: Shared exit-code scheme across scripts

- **Decision:** 0 success; 101-104 argument errors (from `parseCliCommand`); 201+ per-script failures; 255 unexpected.
- **Why:** Rationale not documented in code.
- **Where:** `scripts/lib/cli-args.ts`; `EXIT_CODE` in each script.
- **Consequence:** Callers that branch on codes break if numbers are reassigned; the 2xx values differ between scripts.

### D-53: `database reset` drops both the `drizzle` and `public` schemas

- **Decision:** `resetSchema` runs `DROP SCHEMA IF EXISTS drizzle CASCADE`, same for `public`, then `CREATE SCHEMA public`.
- **Why:** Rationale not documented in code (the script prints "Run ... migrate to rebuild the tables").
- **Where:** `repositories/database.ts` (`resetSchema`); `scripts/database.ts` (`reset`).
- **Consequence:** Dropping only `public` would leave the `drizzle` schema in place, so a rebuild would not start from a clean state.

### D-56: Several migrations destroy data

- **Decision:** `0012` deletes soft-deleted admin rows; `0013` drops ten menu tables (`CASCADE`); `0015` drops `admins`, creates `users`, copies no rows.
- **Why:** Rationale not documented in code.
- **Where:** `versions/0012_rename_admin_users_to_admins.sql`, `versions/0013_sticky_mystique.sql`, `versions/0015_admins_to_users.sql`.
- **Consequence:** Applying these to a database with data removes it; they are not reversible.

## Menu schema

### D-57: `menu_config` uses `client_id` as primary key and anchors all menu tables

- **Decision:** `menu_config.client_id` (`varchar(50)`) is PK -> `clients.id` (`ON DELETE/UPDATE CASCADE`); top-level menu tables reference `config_id`.
- **Why:** Owner choice (Option A): 1:1 menu per client with zero extra lookup from `clientId` and a single anchor for cascade deletion.
- **Where:** `models/menu/config.ts`; `categories.ts`, `addons.ts`, `products.ts`, `popups.ts`, `signatures.ts`, `pairings.ts`.
- **Consequence:** Deleting or re-keying a client cascades through `menu_config` to all menu data; multi-menu per client later requires replacing the PK.

### D-58: Single-column inline FKs everywhere; cross-tenant link checks live in services

- **Decision:** All menu FKs are single-column inline `.references(...)` with no composite `(config_id, id)` foreign keys.
- **Why:** Owner choice for uniform model style and to avoid PostgreSQL diamond `ON UPDATE CASCADE` conflicts on `config_id` when renaming `clients.id`.
- **Where:** `models/menu/products.ts`, `product-addons.ts`, `product-related.ts`, `signatures.ts`, `pairing-items.ts`.
- **Consequence:** PostgreSQL does not block cross-tenant links on its own; write services must verify both sides share `configId` in a transaction.

### D-59: Pure child and join tables omit `config_id` and inherit ownership from their parent

- **Decision:** `menu_product_prices`, `menu_product_addons`, `menu_product_related`, and `menu_pairing_items` reference only `product_id` / `pairing_id`.
- **Why:** Owner choice to avoid redundant `varchar(50)` columns and extra indexes on rows strictly owned by a product or pairing.
- **Where:** `models/menu/product-prices.ts`, `product-addons.ts`, `product-related.ts`, `pairing-items.ts`.
- **Consequence:** Menu reads join these four tables via `menu_products` or `menu_pairings`, and parent deletes cascade them directly.

### D-60: Every non-anchor menu table has an identity `id` PK plus a unique index on its natural key

- **Decision:** Link/featured tables (`product_addons`, `product_related`, `signatures`, `pairing_items`, `popups`) use an identity `id` PK + `uniqueIndex`.
- **Why:** Owner choice to keep a uniform single-column integer PK across all tables.
- **Where:** `models/menu/product-addons.ts`, `product-related.ts`, `signatures.ts`, `pairing-items.ts`, `popups.ts`.
- **Consequence:** Dropping a unique index allows duplicate links or multiple popups per menu; REST endpoints can address rows by `id`.

### D-61: Uncategorized products are valid; deleting a category sets `category_id` to `NULL`

- **Decision:** `menu_products.category_id` is nullable with `ON DELETE SET NULL ON UPDATE CASCADE`, indexed by `ix_menu_products_category`.
- **Why:** Owner choice so uncategorized products are allowed and deleting a category preserves its products instead of deleting them.
- **Where:** `models/menu/products.ts` (`categoryId`, `ix_menu_products_category`).
- **Consequence:** Menu reads must handle `category_id IS NULL` products; removing `ix_menu_products_category` makes category deletes scan `menu_products`.

### D-62: Single-price and multi-variant pricing share `menu_product_prices`, max one unlabeled row

- **Decision:** `menu_products` has no price column; `menu_product_prices` enforces paired labels and `UNIQUE(product_id) WHERE name_en IS NULL`.
- **Why:** Owner choice to isolate pricing in one table without duplicating `price`/`discount`/`final` columns on `menu_products`.
- **Where:** `models/menu/product-prices.ts` (`ix_menu_product_prices_single_unlabeled`, `ck_menu_product_prices_name_pair`), `products.ts`.
- **Consequence:** Each product can have at most one unlabeled base price and any number of localized variants; half-null EN/AR labels fail in SQL.

### D-63: Prices and discounts are non-negative integers with stored generated `final`

- **Decision:** `price` and `discount` are `integer >= 0` with `discount <= price`; `final` is `GENERATED ALWAYS AS (price - discount) STORED`.
- **Why:** Enforces exact arithmetic and valid discounts at the database level.
- **Where:** `models/menu/addons.ts`, `product-prices.ts`, `pairings.ts`.
- **Consequence:** `final` is read-only; services and frontend must share one integer currency unit convention (whole vs minor units).

### D-64: Popups live in `menu_popups` (1:1 today) with `enabled` requiring `image`

- **Decision:** Popup fields (`enabled`, `image`, `target_url`, `delay_seconds`) live in `menu_popups` (`UNIQUE(config_id)`, `enabled => image NOT NULL`).
- **Why:** Owner choice to keep `menu_config` strictly configuration and group popups with marketing tables (`signatures`, `pairings`).
- **Where:** `models/menu/popups.ts`, `models/menu/config.ts`.
- **Consequence:** Enabling a popup without an image fails in SQL; supporting multiple popups later only requires dropping `ix_menu_popups_config`.

### D-65: Menu models live in `models/menu/` with per-table limits and a `_index.ts` barrel

- **Decision:** `Proj/drizzle.config.ts` scans `./backend/models/**/*.ts`; each file owns its `*_LIMITS` and inline `CHECK`s and is re-exported by `_index.ts`.
- **Why:** Owner choice for one table per file without a shared `constants.ts`, matching `clients.ts`, `users.ts`, and `reviews.ts`.
- **Where:** `Proj/drizzle.config.ts`; `models/menu/_index.ts`; `models/menu/*.ts`.
- **Consequence:** Reverting `drizzle.config.ts` to `./backend/models` stops Drizzle Kit from discovering nested tables under `models/menu/`.

### D-66: Category and addon names are unique per menu via `lower(trim(...))` indexes

- **Decision:** `menu_categories` and `menu_addons` enforce case- and whitespace-insensitive unique `name_en` and `name_ar` per `config_id`; products do not.
- **Why:** Owner choice to block duplicate category/addon labels per menu while allowing identically named products across categories.
- **Where:** `models/menu/categories.ts`, `addons.ts` (`ix_menu_*_name_en`/`_ar`); `repositories/menu/categories.ts`, `addons.ts` (`isNameTaken`).
- **Consequence:** Dropping these indexes allows duplicate names under concurrent writes; `isNameTaken` uses `lower(trim(...))` to hit them directly.

## Menu repositories

### D-67: Every repository accepts an optional `DbExecutor` for transaction composition

- **Decision:** All repositories (`clients`, `users`, `reviews`, `database`, `repositories/menu/*`) take `executor: DbExecutor = db` as their final parameter.
- **Why:** Lets multi-table menu writes and `menu_config.touch` share one `db.transaction` while keeping single-call callers unchanged.
- **Where:** `lib/db.ts` (`DbTransaction`, `DbExecutor`); `repositories/*.ts`; `repositories/menu/*.ts`.
- **Consequence:** Passing `db` instead of `tx` inside a transaction runs outside the transaction boundary and breaks rollback atomicity.

### D-68: Menu repositories mirror `models/menu/` in `repositories/menu/` with private `_helpers.ts`

- **Decision:** Each of the 11 menu tables has its own file re-exported by `_index.ts`; shared SQL and guard helpers stay internal in `_helpers.ts`.
- **Why:** Keeps query code modular per table with one barrel import while keeping raw SQL builders (`buildSortOrderCase`, `buildNextSortOrder`) private.
- **Where:** `repositories/menu/_index.ts`; `repositories/menu/_helpers.ts`; `repositories/menu/*.ts`.
- **Consequence:** Re-exporting `_helpers.ts` or putting multi-table orchestration in repositories leaks raw SQL and transaction flow out of services.

### D-69: `MenuConfigRepository` sets `updated_at` via PostgreSQL `clock_timestamp()`

- **Decision:** `MenuConfigRepository.update` and `touch` write ``sql`clock_timestamp()` `` instead of JS `new Date()`.
- **Why:** Prevents app/DB clock skew from moving `updated_at` backwards relative to `DEFAULT now()`, and advances timestamps inside one transaction.
- **Where:** `repositories/menu/config.ts` (`update`, `touch`).
- **Consequence:** Reverting to `new Date()` can write `updated_at` earlier than `insert`'s `DEFAULT now()` when app and DB clocks diverge.

### D-70: Link-table mutations use natural keys; empty `update` reads back; `reorder` deduplicates

- **Decision:** Link repos (`product-addons`/`related`, `signatures`, `pairing-items`) write by natural key; empty `update` reads back; `reorder` deduplicates.
- **Why:** Matches link REST keys, avoids Drizzle's `"No values to set"` error on empty/all-`undefined` patches, and prevents sort-order gaps on duplicate ids.
- **Where:** `repositories/menu/_helpers.ts` (`hasDefinedValues`); `repositories/menu/*.ts` (`update`, `updateMany`, `delete`, `deleteMany`, `reorder*`).
- **Consequence:** Removing the guard makes `{}` patches throw 500; removing deduplication leaves gaps in `sort_order` when duplicate ids are passed.

## Menu storage, DTOs, and routes

### D-71: Cloudflare R2 client uses `WHEN_REQUIRED` checksums, null-on-404 reads, and guarded bulk deletes

- **Decision:** `lib/r2.ts` uses `WHEN_REQUIRED` checksums for R2, maps 404 to `null` on `get`/`head`, chunks deletes at 1000, and rejects empty prefixes.
- **Why:** Prevents R2 rejections from default AWS SDK checksum headers, avoids 404 exceptions on reads, and blocks accidental full-bucket wipes.
- **Where:** `lib/r2.ts` (`r2Client`, `getObject`, `headObject`, `deleteObjects`, `deletePrefix`); `lib/env.ts` (`R2_*`).
- **Consequence:** Removing `WHEN_REQUIRED` can fail R2 requests; removing the empty-prefix check would allow `deletePrefix("")` to wipe the bucket.

### D-72: Menu DTOs split into `dtos/read/` and `dtos/write/` by 7 business contexts plus full `menu`

- **Decision:** `routes/menu/dtos/` groups DTOs into `config`, `categories`, `addons`, `products`, `popup`, `signatures`, `pairings`, plus `read/menu.ts`.
- **Why:** Owner choice to separate read/write DTOs and model aggregate contexts (product + child tables; pairing + items) rather than 11 raw table files.
- **Where:** `routes/menu/dtos/_index.ts`; `routes/menu/dtos/read/*.ts`; `routes/menu/dtos/write/*.ts`.
- **Consequence:** Child tables (`product-prices`, `product-addons`, `product-related`, `pairing-items`) live inside `products.ts` and `pairings.ts` contexts.

### D-73: Menu read DTOs use `{ en, ar }`, flat `MenuDto` without product duplication, and expose `sortOrder`

- **Decision:** Localized fields map to `LocalizedText` (`{ en, ar }`); `MenuDto` returns flat arrays and `popup: MenuPopupDto | null`;
  ordered DTOs include `sortOrder`; `MenuConfigDto` exposes `id` (`clientId`).
- **Why:** Owner choice: `{ en, ar }` matches `src/lib/i18n`, flat `MenuDto` avoids product duplication, `sortOrder` aids admin UIs, and `id` aligns DTOs.
- **Where:** `routes/menu/dtos/read/_helpers.ts` (`LocalizedText`, `DeletedCountDto`); `routes/menu/dtos/read/menu.ts`; `routes/menu/dtos/read/*.ts`.
- **Consequence:** Consumers group products by `categoryId` client-side; clients without a popup row receive `popup: null` instead of a synthesized default.

### D-74: `GET /api/:clientPath/menu` runs weak `etag()` inside `compress()` and retains CORS headers on `304`

- **Decision:** `app.ts` adds `compress()` and CORS `ETag`/`If-None-Match`; `MenuReadController` uses `etag({ weak: true, retainedHeaders })`.
- **Why:** Weak ETags stay valid across gzip/identity encodings, and retaining `Access-Control-*` prevents browsers from blocking cross-origin `304`s.
- **Where:** `app.ts`; `routes/menu/controllers/menu.ts` (`MENU_ETAG_HEADERS`, `MenuReadController.routes`).
- **Consequence:** Removing `Access-Control-*` from `retainedHeaders` breaks cross-origin `304`s; placing `etag()` outside `compress()` compresses cache hits.

### D-75: Menu services, controllers, and errors split by context under `routes/menu/`, aggregated by `controller.ts`

- **Decision:** `routes/menu/services/`, `controllers/`, and `errors/` split by context with `_index.ts` barrels;
  `routes/menu/controller.ts` mounts all sub-controllers for `app.ts`.
- **Why:** Owner choice to keep each menu slice modular while preserving the single `routes/<feature>/controller.ts` mount convention in `app.ts`.
- **Where:** `routes/menu/controller.ts`; `routes/menu/controllers/_index.ts`; `routes/menu/services/_index.ts`; `routes/menu/errors/_index.ts`.
- **Consequence:** Adding a new menu slice registers its sub-controller in `routes/menu/controller.ts` without modifying `app.ts`.

### D-76: Menu errors isolate `FieldErrorMap` per slice; write DTO helpers live in `dtos/write/_helpers.ts`; services keep helpers inline

- **Decision:** Each menu slice owns `errors/<slice>.ts`; write DTO primitives and shared schemas live in `dtos/write/_helpers.ts`;
  services have no shared `_helpers.ts`.
- **Why:** Prevents `FieldErrorMap` field-name collisions across slices while avoiding fragmented micro-helper files.
- **Where:** `routes/menu/errors/*.ts`; `routes/menu/dtos/write/_helpers.ts`; `routes/menu/services/*.ts`.
- **Consequence:** Every slice can map shared field names (such as `nameEn`, `price`, `ids`) independently without affecting other slices.

### D-77: `menu_config` has no HTTP `DELETE` route; admin menu writes touch `updated_at` only on actual changes

- **Decision:** `MenuConfigController` exposes `GET`, `POST`, `PATCH` only (menu deletion cascades from CLI client deletion, D-57).
  Admin writes skip `touch` on no-op patches, no-op reorders, no-op image/popup deletes, and `deleteMany` with 0 deletions.
- **Why:** Owner choice: deleting a menu is a destructive client-level operation, and skipping no-op touches preserves `GET /menu` ETag caches.
- **Where:** `routes/menu/controllers/config.ts`; `routes/menu/services/{config,categories,addons,products,popup}.ts`.
- **Consequence:** Removing the no-op guards bumps `menu_config.updated_at` on unchanged saves and needlessly invalidates public menu ETags.

### D-78: Multi-row menu slices expose atomic bulk endpoints (`POST /bulk`, `PATCH /bulk`, `POST /delete`), capped at 100

- **Decision:** `categories`, `addons`, and `products` expose `POST /bulk`, `PATCH /bulk` (per-item patches returning rows in request order),
  and `POST /delete` (deduplicated ids, `DeletedCountDto`), capped at `MAX_BULK_ITEMS = 100`; bulk `items` validation falls back to `INVALID_INPUT`.
- **Why:** Owner choice (Option B) for single-transaction multi-row edits; `items` stays unmapped because `parseInput` reads `path[0]` only (D-4).
- **Where:** `routes/menu/dtos/write/_helpers.ts`; `routes/menu/controllers/{categories,addons,products}.ts`;
  `routes/menu/services/{categories,addons,products}.ts`.
- **Consequence:** Mapping `items` in `FieldErrorMap` would misclassify nested item errors; any 404 or 409 rolls back the entire bulk transaction.

### D-79: Bulk renames stage colliding rows on temporary names inside the transaction

- **Decision:** In `MenuCategoryService.updateMany` and `MenuAddonService.updateMany`, when any entry's new `nameEn`/`nameAr` matches another row's
  current name, name-changing entries first update to `__tmp_<uuid>_<id>` inside `db.transaction` before applying final names.
- **Why:** PostgreSQL cannot `DEFER` expression unique indexes (`lower(trim(...))`), so sequential `UPDATE`s would throw `23505` (500) on swaps or chains.
- **Where:** `routes/menu/services/categories.ts` (`updateMany`); `routes/menu/services/addons.ts` (`updateMany`).
- **Consequence:** Non-colliding bulk updates pay zero extra queries; swaps and chains succeed atomically without exposing temporary names.

### D-80: Menu images use dedicated multipart endpoints and cache-busted R2 keys

- **Decision:** Product and popup JSON `POST`/`PATCH` DTOs reject `image`; images mutate only via `POST .../image` (multipart `file` or `image`, max 5 MiB)
  and `DELETE .../image`. Keys use `<clientId>/products/<productId>-<uuid8>.<ext>` and `<clientId>/popup-<uuid8>.<ext>` with `immutable` cache headers.
- **Why:** Prevents unvalidated URLs in the database, keeps R2 object lifecycles tied to DB rows, and guarantees cache busting when replacing images.
- **Where:** `routes/menu/dtos/write/{_helpers,products,popup}.ts`; `routes/menu/controllers/{products,popup}.ts`; `routes/menu/services/{products,popup}.ts`.
- **Consequence:** Uploads write to R2 before DB commit and clean up the new object on DB failure; old R2 objects on replace/delete are removed best-effort.

### D-81: Product writes validate all references up front in `db.transaction` and use file-local collaborating classes

- **Decision:** `MenuProductService` validates menu, categories, addons, related products, self-relations, and price ids before executing any write in `tx`;
  `PATCH` diffs `prices` by `id`, replaces `addons`/`related`, and moves `sortOrder` on category change; helpers stay file-local without `lib/logger`.
- **Why:** Drizzle commits a transaction on normal `Result.fail` returns, so pre-write checks preserve atomicity; file-local classes keep service logic modular.
- **Where:** `routes/menu/services/products.ts` (`MenuProductService`, `ProductValidator`, `ProductPrices`, `ProductAddons`, `ProductRelated`, `ProductImages`).
- **Consequence:** Running a validation check after a `tx` write without throwing commits partial changes; services never log directly (`common/http.ts` logs).

### D-82: Popup endpoints upsert on first write, auto-disable on image delete, and treat deletes as idempotent

- **Decision:** `GET /popup` returns `MenuPopupDto | null`; `PATCH /popup` and `POST /popup/image` insert the row if absent;
  `DELETE /popup/image` clears `image` and sets `enabled: false`; `DELETE /popup` and `DELETE /popup/image` return `204` even when already absent.
- **Why:** Fits the 1:1 popup UX without a separate `POST /popup` route while preserving `ck_menu_popups_enabled_requires_image` (D-64) when removing images.
- **Where:** `routes/menu/controllers/popup.ts`; `routes/menu/services/popup.ts` (`MenuPopupService`, `PopupImages`).
- **Consequence:** Clearing `image` without disabling fails the SQL CHECK constraint; enabling before uploading an image returns `400 POPUP_IMAGE_REQUIRED`.

## Removed entries

- Moved to Known issues in [backend.md](backend.md): `D-16` (login shadowing, fixed), `D-26` (code-only master/tenant username uniqueness).
- Trivial / non-breaking behavior removed without renumbering: `D-18`, `D-29`, `D-38`, `D-40`, `D-52`, `D-54`, `D-55`.
