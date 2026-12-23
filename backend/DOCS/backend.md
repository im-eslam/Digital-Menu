# Backend reference

Reference for `Proj/backend/`, derived from the code. Paths are relative to `Proj/backend/` unless they start with `Proj/`.
Why something is the way it is: [backend-decisions.md](backend-decisions.md).

## Overview

A Hono HTTP API on Node with PostgreSQL storage. It serves per-client (multi-tenant) reviews and user management. Tenants are rows in `clients`.

<!-- prettier-ignore -->
| Part | Technology |
|---|---|
| Runtime | Node `>=22.18.0` (`engines`), TypeScript run with `--experimental-strip-types` |
| HTTP | `hono` ^4.13.23, `@hono/node-server`, `hono-rate-limiter` |
| Database | PostgreSQL via `pg` ^8.23.1, `drizzle-orm` ^0.45.4, `drizzle-kit` ^0.31.11 |
| Validation | `zod` ^4.6.7 |
| Auth | `hono/jwt` (HS256), `bcryptjs` ^3.0.3 |
| Logging | `pino` ^10.4.0 (`pino-pretty` outside production) |
| Checks | `prettier`, `oxlint`, `tsc -b` (no test files exist) |

**Public API.** Unauthenticated routes under `/api`: `GET /api/health`, `POST /api/:clientPath/review`, login and logout.

**Client-admin API.** Routes under `/api/:clientPath/admin/...` guarded by a bearer token. They cover reviews, tenant users, and the caller's profile.

**Master CLI.** `scripts/` run through `npm run script:*`. They are the only path for clients, master users, and database operations. See D-49.

## Setup

Run all commands from `Proj/` (where `package.json` lives). Variables load from `Proj/.env` through `--env-file-if-exists=.env`.

<!-- prettier-ignore -->
| Name | Purpose | Validated at startup |
|---|---|---|
| `NODE_ENV` | `development` (default), `test`, or `production`; production disables pretty logs | yes |
| `PORT` | Listen port, integer 1-65535, default `3000` | yes |
| `TRUST_PROXY` | Boolean string, default `false`; use last `x-forwarded-for` for rate limits | yes |
| `DATABASE_URL` | PostgreSQL connection string, required | yes |
| `JWT_SECRET` | HS256 signing secret, at least 32 characters | yes |
| `CORS_ORIGINS` | Comma-separated allowed origins, required | yes |
| `NODE_OPTIONS` | Read and extended by `scripts/database.ts` for drizzle-kit | no |

Validation happens when `lib/env.ts` is first imported (server, scripts, `drizzle.config.ts`). See D-6.

<!-- prettier-ignore -->
| Task | Command |
|---|---|
| Install | `npm install` (`package-lock.json` present) |
| Run API (watch) | `npm run api:dev` |
| Run API | `npm run api:preview` |
| Generate migration | `npm run script:database -- generate` |
| Apply migrations | `npm run script:database -- migrate` |
| Reset database | `npm run script:database -- reset --yes` |
| Format / check | `npm run code:format` / `npm run code:check` |

`code:check` is `prettier --check . && oxlint && tsc -b`. Other `package.json` scripts: `dev`, `build`, `preview` (frontend). `script:menu` and `R2_*` were removed.

## Layers

Import rules below are what the code does today, taken from the import graph; no tool enforces them that I found.
The task's names map as: schema = `models/`, features = `routes/`, migrations = `versions/`.

<!-- prettier-ignore -->
| Layer | Responsibility | May import |
|---|---|---|
| `lib/` | env, db pool, logger, password hashing, JWT | `lib`, `common` |
| `common/` | `Result`/`Outcome`, HTTP mapping, validation helper, global errors | `common`, `lib` |
| `middleware/` | Body limit and rate limiter | `common`, `lib` |
| `models/` | Drizzle tables, limits, permission bits | `models` |
| `repositories/` | Static query classes, one per table plus `DatabaseRepository` | `lib`, `models` |
| `routes/` | One folder per feature: controller, service, errors, dtos | `common`, `lib`, `middleware`, `models`, `repositories`, other `routes` |
| `app.ts` | Global middleware, mounts the four controllers, 404 and 500 handlers | `routes`, `common`, `lib`, `middleware` |
| `server.ts` | Starts the server, handles SIGINT and SIGTERM | `app`, `lib` |
| `scripts/` | CLI entry points (`database`, `clients`, `users`) and `scripts/lib` | `common`, `lib`, `models`, `repositories` |
| `versions/` | Generated SQL migrations and drizzle snapshots | none |

## Routes

15 routes, all mounted under `/api` in `app.ts`. Middleware order for every request:

<!-- prettier-ignore -->
| Order | Middleware | Applies to |
|---|---|---|
| 1 | `requestId()` | `*` |
| 2 | `secureHeaders()` | `*` |
| 3 | `cors(...)` from `CORS_ORIGINS` | `/api/*` |
| 4 | `limitBody(1 MiB)` | `/api/*` |
| 5 | `compress()` | `/api/:clientPath/admin/reviews` |
| 6 | Router mount order: database, auth, users, reviews | `/api` |

Auth column: `none`; `requireUser` (token, client optional, sets `user`); `requireAuth` (token, client required, sets `user`, `clientId`).
Permission checks follow `requireAuth` through `requirePermission(flag)`. Master passes every permission check.

Error aliases used in the table (status per code is in [Errors](#errors)):

<!-- prettier-ignore -->
| Alias | Expands to |
|---|---|
| `AUTH` | `UNAUTHORIZED`, `TOKEN_EXPIRED` |
| `CI` | `CLIENT_INACTIVE` |
| `IP` | `INSUFFICIENT_PERMISSIONS` |
| `CNF` | `CLIENT_NOT_FOUND` |
| `GUARD` | `AUTH`, `CI`, `IP`, `CNF` (`requireAuth` plus `requirePermission`) |
| `RATE` | `GLOBAL_TOO_MANY_REQUESTS` |
| `V-USERNAME` | `USERNAME_REQUIRED`, `USERNAME_TOO_SHORT`, `USERNAME_TOO_LONG`, `USERNAME_INVALID_FORMAT` |
| `V-PASSWORD` | `PASSWORD_REQUIRED`, `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG` |
| `V-INPUT` | `INVALID_INPUT` |
| `V-LOGIN` | `V-USERNAME`, `V-PASSWORD`, `V-INPUT` |
| `V-PROFILE` | `V-USERNAME`, `V-PASSWORD`, `CURRENT_PASSWORD_REQUIRED`, `LANGUAGE_INVALID`, `V-INPUT` |
| `V-USER` | `V-USERNAME`, `V-PASSWORD`, `LANGUAGE_INVALID`, `PERMISSIONS_INVALID`, `V-INPUT` |
| `W-USER` | `V-USER`, `USERNAME_TAKEN` |
| `V-REVIEW` | `MESSAGE_REQUIRED`, `MESSAGE_TOO_SHORT`, `MESSAGE_TOO_LONG`, `NAME_TOO_LONG`, `CONTACT_TOO_LONG`, `V-INPUT` |
| `V-LIST` | `SEARCH_TOO_LONG`, `V-INPUT` |
| `V-IDS` | `NO_IDS_PROVIDED`, `TOO_MANY_IDS`, `V-INPUT` |

Every route can also return `GLOBAL_PAYLOAD_TOO_LARGE` and `GLOBAL_SERVER_ERROR`; unknown paths return `GLOBAL_NOT_FOUND`.
Permission flags are keys of `USER_PERMISSIONS` (`models/users.ts`). `-` means none.

<!-- prettier-ignore -->
| Method | Path | Feature | Auth | Permission flag | Rate limit | Success | Error codes |
|---|---|---|---|---|---|---|---|
| GET | `/api/health` | database | none | - | - | 204 | none (database failure gives `GLOBAL_SERVER_ERROR`) |
| POST | `/api/:clientPath/admin/login` | auth | none | - | 10 / 15 min | 200 | `V-LOGIN`, `INVALID_CREDENTIALS`, `CI`, `RATE` |
| POST | `/api/:clientPath/admin/logout` | auth | none | - | - | 204 | none |
| GET | `/api/:clientPath/admin/me` | users | requireUser | - | - | 200 | `AUTH`, `CI` |
| PATCH | `/api/:clientPath/admin/me` | users | requireUser | - | - | 200 | `V-PROFILE`, `AUTH`, `INVALID_CURRENT_PASSWORD`, `CI`, `USERNAME_TAKEN` |
| GET | `/api/:clientPath/admin/users/:id` | users | requireAuth | manageUsers | - | 200 | `V-INPUT`, `GUARD`, `USER_NOT_FOUND` |
| GET | `/api/:clientPath/admin/users` | users | requireAuth | manageUsers | - | 200 | `GUARD` |
| POST | `/api/:clientPath/admin/users` | users | requireAuth | manageUsers | - | 200 | `W-USER`, `GUARD` |
| PATCH | `/api/:clientPath/admin/users/:id` | users | requireAuth | manageUsers | - | 200 | `W-USER`, `GUARD`, `CANNOT_UPDATE_SELF`, `USER_NOT_FOUND` |
| DELETE | `/api/:clientPath/admin/users/:id` | users | requireAuth | manageUsers | - | 204 | `V-INPUT`, `GUARD`, `CANNOT_DELETE_SELF`, `USER_NOT_FOUND` |
| POST | `/api/:clientPath/review` | reviews | none | - | 10 / 10 min | 204 | `V-REVIEW`, `CI`, `CNF`, `RATE` |
| GET | `/api/:clientPath/admin/reviews` | reviews | requireAuth | reviews | - | 200 | `V-LIST`, `GUARD` |
| GET | `/api/:clientPath/admin/reviews/:id` | reviews | requireAuth | reviews | - | 200 | `V-INPUT`, `GUARD`, `REVIEW_NOT_FOUND` |
| POST | `/api/:clientPath/admin/reviews/delete` | reviews | requireAuth | reviews | - | 200 | `V-IDS`, `GUARD` |
| POST | `/api/:clientPath/admin/reviews/delete-all` | reviews | requireAuth | reviews | - | 200 | `GUARD` |

Notes:

- The review `204` on a filled `website` honeypot field is also a success. See D-30.
- Success body is the DTO from `*-read-dto.ts`: `UserProfile`, `UserLoginResponse` (`token`, `user`), `ReviewDto`, `ReviewPageDto`, `{ deleted }`.
- `GET /admin/reviews` query: `q` (max 120), `page` (1-10000, default 1), `perPage` (1-100, default 20).
- `POST .../reviews/delete` body: `{ ids: number[] }`, 1-100 unique ids.
- `POST .../admin/login` checks tenant and master candidates in parallel; if both match, the tenant wins (D-14, D-15, K-26).
- Success `204` has no body; success `200` has a JSON body. See D-2.

## Errors

Response body for every error: `{ "errorCode": "<CODE>" }`. Category to status: Validation 400, Unauthorized 401, Forbidden 403, NotFound 404, Conflict 409,
PayloadTooLarge 413, TooManyRequests 429, InternalServerError 500 (`common/http.ts`).

### auth (`routes/auth/errors.ts`)

<!-- prettier-ignore -->
| Code | Status | Condition |
|---|---|---|
| `UNAUTHORIZED` | 401 | Missing/malformed bearer, bad signature, bad payload, user not found, or token/user/path client mismatch |
| `TOKEN_EXPIRED` | 401 | Token verification threw `JwtTokenExpired` |
| `INVALID_CREDENTIALS` | 401 | Neither tenant nor master matched username + password at login (checked in parallel; tenant wins on collision) |
| `CLIENT_INACTIVE` | 403 | Non-master user of an inactive client (login after password check, or any authenticated request) |
| `INSUFFICIENT_PERMISSIONS` | 403 | `(permissions & required) !== required` and not master |
| `CLIENT_NOT_FOUND` | 404 | Master on a `requireAuth` route whose `:clientPath` matches no client |

### users (`routes/users/errors.ts`)

<!-- prettier-ignore -->
| Code | Status | Condition |
|---|---|---|
| `INVALID_CURRENT_PASSWORD` | 401 | `currentPassword` does not match on `PATCH /admin/me` |
| `CANNOT_UPDATE_SELF` | 403 | `PATCH /admin/users/:id` targets the caller |
| `CANNOT_DELETE_SELF` | 403 | `DELETE /admin/users/:id` targets the caller |
| `USER_NOT_FOUND` | 404 | Id absent, other client, or master |
| `USERNAME_TAKEN` | 409 | Username used by a user of the same client or by the master (master: any tenant user) |
| `USERNAME_REQUIRED` | 400 | `username` not a string |
| `USERNAME_TOO_SHORT` | 400 | Shorter than 3 after trim |
| `USERNAME_TOO_LONG` | 400 | Longer than 50 |
| `USERNAME_INVALID_FORMAT` | 400 | Fails `^[a-zA-Z0-9][a-zA-Z0-9._-]{2,49}$` after trim and lowercase |
| `PASSWORD_REQUIRED` | 400 | `password` not a string |
| `PASSWORD_TOO_SHORT` | 400 | Shorter than 10 (login: empty) |
| `PASSWORD_TOO_LONG` | 400 | Longer than 72 (also `currentPassword` longer than 72) |
| `CURRENT_PASSWORD_REQUIRED` | 400 | `currentPassword` empty or not a string, or `password` sent without it |
| `LANGUAGE_INVALID` | 400 | `language` not `en` or `ar` |
| `PERMISSIONS_INVALID` | 400 | `permissions` missing, not an integer, below 0, or above 7 |
| `INVALID_INPUT` | 400 | Body not JSON, unknown key, empty update, bad `:id`, or an issue with no mapped code |

### reviews (`routes/reviews/errors.ts`)

<!-- prettier-ignore -->
| Code | Status | Condition |
|---|---|---|
| `CLIENT_INACTIVE` | 403 | Public create for an inactive client |
| `CLIENT_NOT_FOUND` | 404 | Public create for an unknown `:clientPath` |
| `REVIEW_NOT_FOUND` | 404 | Id not in the caller's client |
| `MESSAGE_REQUIRED` | 400 | `message` not a string |
| `MESSAGE_TOO_SHORT` | 400 | Shorter than 3 after trim |
| `MESSAGE_TOO_LONG` | 400 | Longer than 1000 |
| `NAME_TOO_LONG` | 400 | `name` longer than 80 |
| `CONTACT_TOO_LONG` | 400 | `contact` longer than 120 |
| `SEARCH_TOO_LONG` | 400 | `q` longer than 120 |
| `NO_IDS_PROVIDED` | 400 | `ids` empty |
| `TOO_MANY_IDS` | 400 | `ids` longer than 100 |
| `INVALID_INPUT` | 400 | Body not JSON, unknown key, null byte, bad `page`/`perPage`/`id`, other |

### database

No feature errors. A failing `select 1` throws and becomes `GLOBAL_SERVER_ERROR`.

### global (`common/types/global-errors.ts`, used in `app.ts` and middleware)

<!-- prettier-ignore -->
| Code | Status | Condition |
|---|---|---|
| `GLOBAL_NOT_FOUND` | 404 | No route matched (`app.notFound`) |
| `GLOBAL_PAYLOAD_TOO_LARGE` | 413 | Body over 1 MiB on `/api/*` |
| `GLOBAL_TOO_MANY_REQUESTS` | 429 | Rate limiter on login or public review create |
| `GLOBAL_SERVER_ERROR` | 500 | Unhandled exception (`app.onError`) |

## Scripts

Scripts are the only path for master operations and for bootstrapping (clients, the first master, migrations). No HTTP route does either. See D-49.
Run as `npm run script:<name> -- <command> ...`. Unknown commands or options exit 101-104. Shared codes: 0 success, 101 no command,
102 invalid options, 103 unknown command, 104 wrong argument count, 255 unexpected error (`scripts/lib/cli-args.ts`). See D-51.

### script:database (`scripts/database.ts`)

<!-- prettier-ignore -->
| Command | Arguments | Options | Exit codes | Confirmation |
|---|---|---|---|---|
| `help` | none | none | 0 | none |
| `generate` | none | none | 0, 202 drizzle-kit failed | none |
| `migrate` | none | none | 0, 202 | none |
| `studio` | none | none | 0, 202 | none |
| `reset` | none | `--yes` | 0, 201 reset without confirmation | `--yes` required (D-50) |

### script:clients (`scripts/clients.ts`)

<!-- prettier-ignore -->
| Command | Arguments | Options | Exit codes | Confirmation |
|---|---|---|---|---|
| `help` | none | none | 0 | none |
| `list` | none | none | 0 | none |
| `create` | `<id> <path> <name>` | none | 0, 203 invalid id, 204 invalid path, 205 invalid name, 207 duplicate id, 208 duplicate path | none |
| `edit` | `<id>` | `--name`, `--id`, `--path` (at least one) | 0, 201 no options, 203, 204, 205, 206 not found, 207, 208 | none |
| `enable` | `<id>` | none | 0, 206 | none |
| `disable` | `<id>` | none | 0, 206 | none |
| `delete` | `<id>` | `--yes` | 0, 202 no confirmation, 206 | `--yes` required |

### script:users (`scripts/users.ts`)

Exit codes: 201 no options, 202 no confirmation, 203 invalid username, 204 invalid password, 205 invalid language, 206 invalid permissions,
207 client not found, 208 user not found, 209 master not found, 210 master already exists, 211 duplicate username.

<!-- prettier-ignore -->
| Command | Arguments | Options | Exit codes (besides shared) | Confirmation |
|---|---|---|---|---|
| `help` | none | none | 0 | none |
| `list` | none | `--client <id>` | 207 | none |
| `create` | `<client-id> <username> <password>` | `--language <en\|ar>`, `--permissions <perms>` | 203, 204, 205, 206, 207, 211 | none |
| `edit` | `<client-id> <username>` | `--username`, `--password`, `--language`, `--permissions` (at least one) | 201, 203-208, 211 | none |
| `delete` | `<client-id> <username>` | `--yes` | 202, 203, 207, 208 | `--yes` required |
| `master-show` | none | none | 0 | none |
| `master-create` | `<username> <password>` | `--language <en\|ar>` | 203, 204, 205, 210, 211 | none |
| `master-edit` | none | `--username`, `--password`, `--language` (at least one) | 201, 203, 204, 205, 209, 211 | none |
| `master-delete` | none | `--yes` | 202, 209 | `--yes` required |

Notes: `<perms>` is comma-separated names (`reviews`, `menu`, `manageUsers`), `all`, `none`, or an integer 0-7.
`create` defaults: permissions `all` (7), language `en`.
Usernames are trimmed and lowercased. Passwords are 10-72 characters.

## Schema

Source: `models/*.ts`; the latest snapshot `versions/meta/0016_snapshot.json` matches these names, CHECKs, indexes, and FK actions.
Application limits live next to each table: `CLIENT_LIMITS`, `USER_LIMITS`, `REVIEW_LIMITS`.

### clients

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `varchar(50)` | no |  | Primary key. Pattern `^[a-z0-9]+(-[a-z0-9]+)*$`, 2-50 (CLI only) |
| `path` | `varchar(50)` | no |  | Public URL segment, same pattern (CLI only) |
| `name` | `varchar(120)` | no |  | 1-120 after trim (CLI only) |
| `is_active` | `boolean` | no | `true` |  |
| `created_at` | `timestamp` | no | `now()` |  |
| `updated_at` | `timestamp` | no | `now()` | Set by `ClientRepository.update` (D-48) |

- Unique index: `ix_clients_path` on `path` (D-47).
- CHECK: none. Foreign keys: none.

### users

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key |
| `client_id` | `varchar(50)` | yes |  | NULL only for the master |
| `username` | `varchar(50)` | no |  | API and CLI store trimmed, lowercase (D-27) |
| `password_hash` | `varchar(255)` | no |  | bcrypt, cost 10 |
| `language` | `varchar(2)` | no | `'en'` |  |
| `is_master` | `boolean` | no | `false` |  |
| `permissions` | `integer` | no | `0` | Bitmask: `reviews` 1, `menu` 2, `manageUsers` 4 |
| `created_at` | `timestamp` | no | `now()` |  |
| `updated_at` | `timestamp` | no | `now()` | Set by `UserRepository.update` (D-48) |

- Unique indexes: `ix_users_username_per_client` on `(client_id, username)` where `client_id IS NOT NULL` (D-42);
  `ix_users_single_master` on `(1)` where `is_master` (D-42).
- CHECK: `ck_users_language` (`language IN ('en', 'ar')`, D-44); `ck_users_master_matches_client` (`is_master = (client_id IS NULL)`, D-41);
  `ck_users_permissions_shape` (`is_master OR permissions BETWEEN 0 AND 7`, D-43).
- Foreign key: `users_client_id_clients_id_fk` `client_id` to `clients.id`, `ON DELETE cascade ON UPDATE cascade` (D-45).

### reviews

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key |
| `client_id` | `varchar(50)` | no |  |  |
| `name` | `varchar(80)` | no | `''` |  |
| `contact` | `varchar(120)` | no | `''` |  |
| `message` | `varchar(1000)` | no |  | At least 3 after trim (code only) |
| `created_at` | `timestamp` | no | `now()` |  |

- Index: `ix_reviews_client_created` on `(client_id, created_at DESC, id DESC)` (D-35). Not unique.
- CHECK: none.
- Foreign key: `reviews_client_id_clients_id_fk` `client_id` to `clients.id`, `ON DELETE cascade ON UPDATE cascade` (D-45).

## Migrations

Journal `versions/meta/_journal.json` lists 17 entries (idx 0-16), matching the 17 `.sql` files. Summaries are from the SQL.

<!-- prettier-ignore -->
| No. | File | Change |
|---|---|---|
| 0000 | `0000_dark_dust.sql` | Creates `clients` (integer id, unique `slug`), `admin_users`, `reviews` (soft-delete columns) and two partial indexes |
| 0001 | `0001_ambitious_solo.sql` | `admin_users.client_id` (integer NOT NULL, FK cascade delete), per-client unique index, `ck_admin_users_language` |
| 0002 | `0002_ambitious_kinsey_walden.sql` | `clients` primary key becomes `slug`; `client_slug` on `admin_users`, `reviews`; FKs cascade |
| 0003 | `0003_living_gladiator.sql` | `ix_reviews_client_created`; drops `reviews.deleted_at` and `updated_at` |
| 0004 | `0004_dazzling_harpoon.sql` | Creates 10 menu tables (`menu_addons` ... `product_related`) with FKs and indexes |
| 0005 | `0005_omniscient_caretaker.sql` | Adds `ix_menu_addons_client`, `ix_menu_products_client` |
| 0006 | `0006_abandoned_power_man.sql` | Renames `clients.slug` to `id` and `client_slug` to `client_id` on `admin_users`; recreates FKs and admin indexes |
| 0007 | `0007_nosy_gladiator.sql` | `reviews.client_slug` to `client_id`; FK and index rebuilt |
| 0008 | `0008_menu_client_id.sql` | `client_slug` to `client_id` on six menu tables; FKs and indexes rebuilt |
| 0009 | `0009_menu_fk_to_config.sql` | Five menu tables' `client_id` FK now references `menu_config.client_id` |
| 0010 | `0010_menu_product_is_single_price.sql` | Adds `menu_products.is_single_price` (backfilled), drops `pricing_type` and its CHECK |
| 0011 | `0011_mighty_magik.sql` | Adds `clients.path` (NOT NULL, no default) and `ix_clients_path` |
| 0012 | `0012_rename_admin_users_to_admins.sql` | Renames `admin_users` to `admins`; deletes soft-deleted rows; drops `deleted_at`; new unique indexes |
| 0013 | `0013_sticky_mystique.sql` | Drops all 10 menu tables; `admins.is_master`, `permissions`; new indexes; master and permissions (0-7) CHECKs |
| 0014 | `0014_parallel_harpoon.sql` | `ck_admins_permissions_shape` range 0-3 |
| 0015 | `0015_admins_to_users.sql` | Drops `admins`; creates `users` with varchar `client_id`, three CHECKs (permissions 0-15), two indexes, FK |
| 0016 | `0016_salty_thunderbird.sql` | `ck_users_permissions_shape` range 0-7 |

Destructive migrations: 0012, 0013, 0015. See D-56.

## Adding a feature

1. Add `models/<name>.ts`: `pgTable`, a `<NAME>_LIMITS` constant, and `export type`. Reference `clients.id` with cascade if the data is per client.
2. Run `npm run script:database -- generate`, review the SQL in `versions/`, then `npm run script:database -- migrate`.
3. Add `repositories/<name>.ts`: a class of `static` methods. Every query on client data takes `clientId` and filters on it (D-31).
4. Add `routes/<feature>/errors.ts`: `<Feature>Errors`, `<Feature>FieldErrors`, and a `FieldErrorMap`, each `as const satisfies Record<string, AppError>`.
5. Add `routes/<feature>/dtos/<x>-write-dto.ts` (Zod, `.strict()`) and `<x>-read-dto.ts` (DTO interface plus a mapper from the row).
6. Add `routes/<feature>/service.ts`: a class of `static` methods returning `Result<T>`.
7. Add `routes/<feature>/controller.ts`: `static routes(): Hono` with a JSDoc `@name` and `@returns` block per route.
   Chain `rateLimit(...)`, `AuthController.requireAuth`, `AuthController.requirePermission(USER_PERMISSIONS.<flag>)`.
   Handlers use `readJsonBody`, `parseInput`, and `handleResult`.
8. Mount it in `app.ts` with `app.route("/api", <Feature>Controller.routes())`.
9. For a new permission bit, add it to `USER_PERMISSIONS` in `models/users.ts` and generate a migration for `ck_users_permissions_shape` (D-43).
10. Run `npm run code:check`.

## Known issues

Categories: stale, mismatch, dead code, unverified, undocumented, security.

<!-- prettier-ignore -->
| Id | Category | File reference | Description |
|---|---|---|---|
| K-1 | mismatch | repository layout | `features/`, `schema/`, `migrations/` do not exist; code uses `routes/`, `models/`, `versions/` |
| K-2 | mismatch | `package.json` | [RESOLVED] `script:menu` pointed to missing `backend/scripts/menu.ts`; entry removed |
| K-4 | stale | `versions/meta/*_snapshot.json` | Stale-terms grep: 6 hits, all `"admins"` in snapshots 0012-0014 (see details) |
| K-5 | mismatch | `lib/env.ts`, `package.json` | [RESOLVED] Unused `R2_*` env vars and `@aws-sdk/client-s3` dependency removed |
| K-6 | dead code | `routes/users/service.ts` | `getClientUser`: `target.isMaster` never true (`ck_users_master_matches_client`) |
| K-7 | dead code | `repositories/users.ts` | `isMaster = false` filters are redundant given `ck_users_master_matches_client` |
| K-8 | dead code | `repositories/users.ts` | `getByUsername` option `includeMaster` is never true for any caller |
| K-9 | dead code | `routes/auth/service.ts` | `login`: null case of `client?.isActive` cannot occur for a non-master candidate |
| K-10 | dead code | `models/users.ts` | `USER_PERMISSIONS.menu` is checked by no route; menu tables dropped in 0013 |
| K-11 | security | `lib/token.ts` | No revocation: logout is a no-op, password change keeps tokens valid up to 2 h |
| K-12 | security | `routes/auth/service.ts` | Master ignores `is_active` of a client (D-12) |
| K-13 | security | `routes/users/service.ts` | Master vs tenant username uniqueness is code-only; races possible (K-27) |
| K-14 | security | `scripts/database.ts` | `reset` is guarded only by `--yes`; no environment check |
| K-15 | security | `routes/reviews/service.ts` | Public create reveals whether a client path exists and is active (D-34) |
| K-16 | security | `middleware/rate-limiter.ts` | No `store` option passed, library default used (see K-20) |
| K-17 | undocumented | `routes/*/controller.ts` | JSDoc omits global 404, 413, 500; `GET /health` omits 500 |
| K-18 | undocumented | `routes/users/service.ts` | Master `PATCH /admin/me` rename is checked against all tenant usernames |
| K-19 | undocumented | `models/`, `scripts/clients.ts` | Code-only rules: client id/path format, minimum lengths, lowercase usernames |
| K-20 | unverified | `hono-rate-limiter`, `hono/jwt` | Library defaults not verified beyond the call sites |
| K-21 | unverified | `versions/` | `generate`/`migrate` not run; snapshot 0016 compared by names and CHECK text only |
| K-22 | unverified | `Proj/backend` | No tests exist; only Zod issue codes were probed (temporary script, removed) |
| K-23 | undocumented | `versions/0011_mighty_magik.sql` | NOT NULL column without default fails on a non-empty `clients` (0001, 0002 too) |
| K-24 | mismatch | `scripts/users.ts` | `USAGE` lists `--permissions` for `master-create`; the command exits 102 |
| K-25 | mismatch | `common/returns.ts` | `code:check` first failed on Prettier here; owner fixed it; git shows it modified |
| K-26 | security | `routes/auth/service.ts` | [FIXED IN THIS PASS] Master shadowed colliding tenant at login (was D-16); consequence: tenant could not log in |
| K-27 | security | `routes/users/service.ts`, `scripts/users.ts` | Master/tenant uniqueness is code-only (was D-26); consequence: direct colliding tenant unreachable; races possible (K-13) |

Resolved in this pass:

- `K-2` (`script:menu` removed from `package.json`), `K-5` (`R2_*` removed from `lib/env.ts`, `@aws-sdk/client-s3` removed from `package.json`),
  `K-26` (former `D-16` login shadowing fixed in `AuthService.login`).

Housekeeping:

- `Docs/Backend.md` (workspace root): old backend doc, not used as a source; owner should delete it.

Details:

- K-1: the backend is `Proj/backend/`, not `backend/` at the workspace root. `Code Archive/menu/` is outside the backend and was not read.
- K-4: `versions/meta/0012_snapshot.json` lines 76, 173; `0013_snapshot.json` lines 76, 193; `0014_snapshot.json` lines 76, 193.
  No `.ts` file has a hit. `versions/0012_*.sql` and `0015_*.sql` also name `admins`, as history.
- K-11: see D-8. K-13: tenant-tenant races hit `ix_users_username_per_client` and surface as `GLOBAL_SERVER_ERROR`.
- K-19: `ix_clients_path` and the primary key are the only database rules on `clients`; format is checked in `scripts/clients.ts` only.

Phase 3 checks with no findings:

- Routes: 15 router definitions in `routes/*/controller.ts`; each mounted once in `app.ts`.
- Permission flags: every `requirePermission` argument matches a `USER_PERMISSIONS` name (`reviews`, `manageUsers`).
- JSDoc vs service: every documented status/code is reachable, and every reachable feature code is documented, apart from K-17.
- Trust boundaries: `UserRepository.getById/update/listAll/getMaster/delete(id)` and all `ClientRepository` methods are trusted.
  Scoped routes call `getById` and `update` only for the caller's own id, or after `getClientUser` checks the client.
  `ReviewRepository` is fully scoped. No scoped route calls `listAll`, `getMaster`, or an unscoped `delete`. Login uses `getMaster` by design.
- Constraints used by code: `ck_users_language` (`LANGUAGES`), `ck_users_permissions_shape` (`ALL_USER_PERMISSIONS`),
  `ix_users_single_master`, `ix_clients_path`.
