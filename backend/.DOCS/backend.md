# Backend reference

Reference for `Proj/backend/`, derived from the code. Paths are relative to `Proj/backend/` unless they start with `Proj/`.
Why something is the way it is: [backend-decisions.md](backend-decisions.md).

## Overview

A Hono HTTP API on Node with PostgreSQL storage. It serves per-client (multi-tenant) menus, reviews, and user management. Tenants are rows in `clients`.

<!-- prettier-ignore -->
| Part | Technology |
|---|---|
| Runtime | Node `>=22.18.0` (`engines`), TypeScript run with `--experimental-strip-types` |
| HTTP | `hono` ^4.13.23, `@hono/node-server`, `hono-rate-limiter` |
| Database | PostgreSQL via `pg` ^8.23.1, `drizzle-orm` ^0.45.4, `drizzle-kit` ^0.31.11 |
| Storage | Cloudflare R2 via `@aws-sdk/client-s3` ^3.1197.0 |
| Validation | `zod` ^4.6.7 |
| Auth | `hono/jwt` (HS256), `bcryptjs` ^3.0.3 |
| Logging | `pino` ^10.4.0 (`pino-pretty` outside production) |
| Checks | `prettier`, `oxlint`, `tsc -b` (no test files exist) |

**Public API.** Unauthenticated routes under `/api`: `GET /api/health`, `GET /api/:clientPath/menu`, `POST /api/:clientPath/review`, login and logout.

**Client-admin API.** Routes under `/api/:clientPath/admin/...` guarded by a bearer token.
They cover reviews, tenant users, the caller's profile, and menu management (config, categories, addons, products, popup).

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
| `R2_ENDPOINT` | Cloudflare R2 S3-compatible endpoint URL, required | yes |
| `R2_ACCESS_KEY_ID` | Cloudflare R2 access key id, required | yes |
| `R2_SECRET_ACCESS_KEY` | Cloudflare R2 secret access key, required | yes |
| `R2_BUCKET_NAME` | Cloudflare R2 bucket name, required | yes |
| `R2_PUBLIC_URL` | Public base URL for R2 objects (trailing slashes stripped), required | yes |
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

`code:check` is `prettier --check . && oxlint && tsc -b`. Other `package.json` scripts: `dev`, `build`, `preview` (frontend).

## Layers

Import rules below are what the code does today, taken from the import graph; no tool enforces them that I found.
The task's names map as: schema = `models/`, features = `routes/`, migrations = `versions/`.

<!-- prettier-ignore -->
| Layer | Responsibility | May import |
|---|---|---|
| `lib/` | env, db pool + `DbExecutor`, R2 storage (`r2.ts`), logger, password hashing, JWT | `lib`, `common` |
| `common/` | `Result`/`Outcome`, HTTP mapping, validation helper, global errors | `common`, `lib` |
| `middleware/` | Body limit (with route overrides, D-36) and rate limiter | `common`, `lib` |
| `models/` | Drizzle tables (including `models/menu/`), limits, permission bits | `models` |
| `repositories/` | Static query classes (including `repositories/menu/`), all accept `DbExecutor` (D-67, D-68) | `lib`, `models` |
| `routes/` | Feature folders (`routes/menu/` splits by context, D-75) | `common`, `lib`, `middleware`, `models`, `repositories`, other `routes` |
| `app.ts` | Global middleware, mounts the five controllers, 404 and 500 handlers | `routes`, `common`, `lib`, `middleware` |
| `server.ts` | Starts the server, handles SIGINT and SIGTERM | `app`, `lib` |
| `scripts/` | CLI entry points (`database`, `clients`, `users`) and `scripts/lib` | `common`, `lib`, `models`, `repositories` |
| `versions/` | Generated SQL migrations and drizzle snapshots | none |

### Menu repositories (`repositories/menu/`)

Barrel: `_index.ts`. Private helpers: `_helpers.ts` (`hasDefinedValues`, `eqOrNull`, `buildNextSortOrder`, `buildSortOrderCase`).
All methods take optional `executor: DbExecutor = db` (D-67). Aliases: `CRUD*` (`insert`/`insertMany`, `update`/`updateMany`, `delete`/`deleteMany`),
`ORD` (`nextSortOrder`, `reorder`), `LIST-P` (`listByConfig`, `listByCategory`, `listByProduct`).

<!-- prettier-ignore -->
| Class (`repositories/menu/`) | Scope | Methods |
|---|---|---|
| `MenuConfigRepository` (`config.ts`) | `configId` | `getById`, `exists`, `insert`, `update`, `touch`, `delete` |
| `MenuCategoryRepository` (`categories.ts`) | `configId` | `listByConfig`, `getById`, `isNameTaken`, `CRUD*`, `ORD` |
| `MenuAddonRepository` (`addons.ts`) | `configId` | `listByConfig`, `getById`, `isNameTaken`, `CRUD*` |
| `MenuProductRepository` (`products.ts`) | `configId` | `listByConfig/Category`, `getById`, `existByIds`, `CRUD*`, `nextSortOrder`, `reorderByCategory` |
| `MenuProductPriceRepository` (`product-prices.ts`) | `productId` | `LIST-P`, `getById`, `CRUD*`, `ORD` |
| `MenuProductAddonRepository` (`product-addons.ts`) | `productId` | `LIST-P`, `getById`, `getByProductAndAddon`, `CRUD*`, `ORD` |
| `MenuProductRelatedRepository` (`product-related.ts`) | `productId` | `LIST-P`, `getById`, `getByProductAndRelated`, `CRUD*`, `ORD` |
| `MenuPopupRepository` (`popups.ts`) | `configId` | `getByConfig`, `insert`, `update`, `delete` |
| `MenuSignatureRepository` (`signatures.ts`) | `configId` | `listByConfig`, `getById`, `exists`, `insert`/`insertMany`, `delete`/`deleteMany`, `ORD` |
| `MenuPairingRepository` (`pairings.ts`) | `configId` | `listByConfig`, `getById`, `CRUD*`, `ORD` |
| `MenuPairingItemRepository` (`pairing-items.ts`) | `pairingId` | `listByConfig`, `listByPairing`, `getById`, `getByPairingAndProduct`, `CRUD*`, `ORD` |

`updateMany` accepts per-item `UpdateMenu*Entry[]` and runs sequentially on `executor`. See D-68, D-69, D-70.

### Menu DTOs (`routes/menu/dtos/`)

Barrel: `routes/menu/dtos/_index.ts`. Read helper: `read/_helpers.ts` (`LocalizedText`: `{ en, ar }`, `DeletedCountDto`: `{ deleted }`).
Top-level read DTOs strip `configId` (`MenuConfigDto` exposes `id` = `clientId`); all fields are `readonly` and ordered DTOs expose `sortOrder` (D-72, D-73).

<!-- prettier-ignore -->
| File (`routes/menu/dtos/read/`) | Exported DTOs | Mappers |
|---|---|---|
| `menu.ts` | `MenuDto` (`config`, `popup`, `addons`, `categories`, `products`, `signatures`, `pairings`) | `toMenu` |
| `config.ts` | `MenuConfigDto` (`id`, `currency`, `updatedAt`) | `toMenuConfig` |
| `categories.ts` | `MenuCategoryDto` (`id`, `name`, `sortOrder`) | `toMenuCategory` |
| `addons.ts` | `MenuAddonDto` (`id`, `name`, `price`, `isAvailable`) | `toMenuAddon` |
| `products.ts` | `MenuProductDto`, `MenuProduct{Price,Addon,Related}Dto` | `toMenuProduct`, `toMenuProduct{Price,Addon,Related}` |
| `popup.ts` | `MenuPopupDto` (`enabled`, `image`, `targetUrl`, `delaySeconds`) | `toMenuPopup` |
| `signatures.ts` | `MenuSignatureDto` (`id`, `productId`, `sortOrder`) | `toMenuSignature` |
| `pairings.ts` | `MenuPairingDto`, `MenuPairingItemDto` | `toMenuPairing`, `toMenuPairingItem` |

Write DTOs live under `routes/menu/dtos/write/` (`.strict()` Zod schemas). Shared helpers and schemas (`MAX_BULK_ITEMS = 100`, `MAX_IMAGE_UPLOAD_BYTES = 5 MiB`,
`ALLOWED_IMAGE_MIME_TYPES`, `idParamSchema`, `deleteIdsInputSchema`, `imageUploadInputSchema`) live in `write/_helpers.ts` (D-76). Implemented slices:
`config.ts`, `categories.ts`, `addons.ts`, `products.ts` (with `createMany`/`updateMany` bulk schemas, D-78), `popup.ts`; `signatures.ts` and `pairings.ts`
are defined for upcoming slices.

## Routes

52 routes, all mounted under `/api` in `app.ts`. Middleware order for every request:

<!-- prettier-ignore -->
| Order | Middleware | Applies to |
|---|---|---|
| 1 | `requestId()` | `*` |
| 2 | `secureHeaders()` | `*` |
| 3 | `cors(...)` from `CORS_ORIGINS` | `/api/*` |
| 4 | `limitBody(1 MiB)` | `/api/*` (deferred when a route attaches its own `limitBody`, D-36) |
| 5 | `compress()` | `/api/:clientPath/admin/reviews`, `/api/:clientPath/menu` |
| 6 | Router mount order: database, auth, users, reviews, menu | `/api` |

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
| `V-MIDS` | `NO_IDS_PROVIDED`, `TOO_MANY_IDS`, `INVALID_IDS`, `V-INPUT` |
| `V-CFG` | `CURRENCY_REQUIRED`, `CURRENCY_TOO_SHORT`, `CURRENCY_TOO_LONG`, `V-INPUT` |
| `V-NAME` | `NAME_EN_REQUIRED`, `NAME_EN_TOO_SHORT`, `NAME_EN_TOO_LONG`, `NAME_AR_REQUIRED`, `NAME_AR_TOO_SHORT`, `NAME_AR_TOO_LONG` |
| `V-CAT` | `V-NAME`, `V-INPUT` |
| `V-ADDON` | `V-NAME`, `PRICE_REQUIRED`, `PRICE_INVALID`, `IS_AVAILABLE_INVALID`, `V-INPUT` |
| `V-DESC` | `DESCRIPTION_EN_INVALID`, `DESCRIPTION_EN_TOO_LONG`, `DESCRIPTION_AR_INVALID`, `DESCRIPTION_AR_TOO_LONG` |
| `V-PROD-SUB` | `PRICES_INVALID`, `ADDONS_INVALID`, `RELATED_INVALID` |
| `V-PROD` | `CATEGORY_ID_INVALID`, `V-NAME`, `V-DESC`, `IS_AVAILABLE_INVALID`, `BADGE_INVALID`, `V-PROD-SUB`, `V-INPUT` |
| `V-REORD-P` | `CATEGORY_ID_INVALID`, `INVALID_IDS`, `V-INPUT` |
| `V-IMG` | `IMAGE_REQUIRED`, `IMAGE_INVALID_TYPE`, `V-INPUT`, `GLOBAL_PAYLOAD_TOO_LARGE` |
| `V-POPUP` | `ENABLED_INVALID`, `TARGET_URL_TOO_LONG`, `TARGET_URL_INVALID`, `DELAY_SECONDS_INVALID`, `POPUP_IMAGE_REQUIRED`, `V-INPUT` |
| `E-CAT` | `CATEGORY_NOT_FOUND`, `CATEGORY_NAME_TAKEN` |
| `E-ADDON` | `ADDON_NOT_FOUND`, `ADDON_NAME_TAKEN` |
| `E-PROD-REF` | `CATEGORY_NOT_FOUND`, `ADDON_NOT_FOUND`, `RELATED_PRODUCT_NOT_FOUND` |
| `E-PROD-UPD` | `PRODUCT_NOT_FOUND`, `PRICE_NOT_FOUND`, `E-PROD-REF` |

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
| GET | `/api/:clientPath/menu` | menu | none | - | - | 200 / 304 | `CI`, `CNF`, `MENU_NOT_FOUND` |
| GET | `/api/:clientPath/admin/menu/config` | menu | requireAuth | menu | - | 200 | `GUARD`, `MENU_NOT_FOUND` |
| POST | `/api/:clientPath/admin/menu/config` | menu | requireAuth | menu | - | 200 | `V-CFG`, `GUARD`, `MENU_ALREADY_EXISTS` |
| PATCH | `/api/:clientPath/admin/menu/config` | menu | requireAuth | menu | - | 200 | `V-CFG`, `GUARD`, `MENU_NOT_FOUND` |
| GET | `/api/:clientPath/admin/menu/categories` | menu | requireAuth | menu | - | 200 | `GUARD`, `MENU_NOT_FOUND` |
| GET | `/api/:clientPath/admin/menu/categories/:id` | menu | requireAuth | menu | - | 200 | `V-INPUT`, `GUARD`, `CATEGORY_NOT_FOUND` |
| POST | `/api/:clientPath/admin/menu/categories` | menu | requireAuth | menu | - | 200 | `V-CAT`, `GUARD`, `MENU_NOT_FOUND`, `CATEGORY_NAME_TAKEN` |
| POST | `/api/:clientPath/admin/menu/categories/bulk` | menu | requireAuth | menu | - | 200 | `V-INPUT`, `GUARD`, `MENU_NOT_FOUND`, `CATEGORY_NAME_TAKEN` |
| PATCH | `/api/:clientPath/admin/menu/categories/bulk` | menu | requireAuth | menu | - | 200 | `V-INPUT`, `GUARD`, `E-CAT` |
| POST | `/api/:clientPath/admin/menu/categories/delete` | menu | requireAuth | menu | - | 200 | `V-MIDS`, `GUARD`, `MENU_NOT_FOUND` |
| POST | `/api/:clientPath/admin/menu/categories/reorder` | menu | requireAuth | menu | - | 204 | `INVALID_IDS`, `V-INPUT`, `GUARD`, `MENU_NOT_FOUND` |
| PATCH | `/api/:clientPath/admin/menu/categories/:id` | menu | requireAuth | menu | - | 200 | `V-CAT`, `GUARD`, `E-CAT` |
| DELETE | `/api/:clientPath/admin/menu/categories/:id` | menu | requireAuth | menu | - | 204 | `V-INPUT`, `GUARD`, `CATEGORY_NOT_FOUND` |
| GET | `/api/:clientPath/admin/menu/addons` | menu | requireAuth | menu | - | 200 | `GUARD`, `MENU_NOT_FOUND` |
| GET | `/api/:clientPath/admin/menu/addons/:id` | menu | requireAuth | menu | - | 200 | `V-INPUT`, `GUARD`, `ADDON_NOT_FOUND` |
| POST | `/api/:clientPath/admin/menu/addons` | menu | requireAuth | menu | - | 200 | `V-ADDON`, `GUARD`, `MENU_NOT_FOUND`, `ADDON_NAME_TAKEN` |
| POST | `/api/:clientPath/admin/menu/addons/bulk` | menu | requireAuth | menu | - | 200 | `V-INPUT`, `GUARD`, `MENU_NOT_FOUND`, `ADDON_NAME_TAKEN` |
| PATCH | `/api/:clientPath/admin/menu/addons/bulk` | menu | requireAuth | menu | - | 200 | `V-INPUT`, `GUARD`, `E-ADDON` |
| POST | `/api/:clientPath/admin/menu/addons/delete` | menu | requireAuth | menu | - | 200 | `V-MIDS`, `GUARD`, `MENU_NOT_FOUND` |
| PATCH | `/api/:clientPath/admin/menu/addons/:id` | menu | requireAuth | menu | - | 200 | `V-ADDON`, `GUARD`, `E-ADDON` |
| DELETE | `/api/:clientPath/admin/menu/addons/:id` | menu | requireAuth | menu | - | 204 | `V-INPUT`, `GUARD`, `ADDON_NOT_FOUND` |
| GET | `/api/:clientPath/admin/menu/products` | menu | requireAuth | menu | - | 200 | `CATEGORY_ID_INVALID`, `GUARD`, `MENU_NOT_FOUND` |
| GET | `/api/:clientPath/admin/menu/products/:id` | menu | requireAuth | menu | - | 200 | `V-INPUT`, `GUARD`, `PRODUCT_NOT_FOUND` |
| POST | `/api/:clientPath/admin/menu/products` | menu | requireAuth | menu | - | 200 | `V-PROD`, `GUARD`, `MENU_NOT_FOUND`, `E-PROD-REF` |
| POST | `/api/:clientPath/admin/menu/products/bulk` | menu | requireAuth | menu | - | 200 | `V-INPUT`, `GUARD`, `MENU_NOT_FOUND`, `E-PROD-REF` |
| PATCH | `/api/:clientPath/admin/menu/products/bulk` | menu | requireAuth | menu | - | 200 | `CANNOT_RELATE_SELF`, `V-INPUT`, `GUARD`, `E-PROD-UPD` |
| POST | `/api/:clientPath/admin/menu/products/delete` | menu | requireAuth | menu | - | 200 | `V-MIDS`, `GUARD`, `MENU_NOT_FOUND` |
| POST | `/api/:clientPath/admin/menu/products/reorder` | menu | requireAuth | menu | - | 204 | `V-REORD-P`, `GUARD`, `MENU_NOT_FOUND`, `CATEGORY_NOT_FOUND` |
| POST | `/api/:clientPath/admin/menu/products/:id/image` | menu | requireAuth | menu | - | 200 | `V-IMG`, `GUARD`, `PRODUCT_NOT_FOUND` |
| DELETE | `/api/:clientPath/admin/menu/products/:id/image` | menu | requireAuth | menu | - | 204 | `V-INPUT`, `GUARD`, `PRODUCT_NOT_FOUND` |
| PATCH | `/api/:clientPath/admin/menu/products/:id` | menu | requireAuth | menu | - | 200 | `V-PROD`, `CANNOT_RELATE_SELF`, `GUARD`, `E-PROD-UPD` |
| DELETE | `/api/:clientPath/admin/menu/products/:id` | menu | requireAuth | menu | - | 204 | `V-INPUT`, `GUARD`, `PRODUCT_NOT_FOUND` |
| GET | `/api/:clientPath/admin/menu/popup` | menu | requireAuth | menu | - | 200 | `GUARD`, `MENU_NOT_FOUND` |
| PATCH | `/api/:clientPath/admin/menu/popup` | menu | requireAuth | menu | - | 200 | `V-POPUP`, `GUARD`, `MENU_NOT_FOUND` |
| DELETE | `/api/:clientPath/admin/menu/popup` | menu | requireAuth | menu | - | 204 | `GUARD`, `MENU_NOT_FOUND` |
| POST | `/api/:clientPath/admin/menu/popup/image` | menu | requireAuth | menu | - | 200 | `V-IMG`, `GUARD`, `MENU_NOT_FOUND` |
| DELETE | `/api/:clientPath/admin/menu/popup/image` | menu | requireAuth | menu | - | 204 | `GUARD`, `MENU_NOT_FOUND` |

Notes:

- The review `204` on a filled `website` honeypot field is also a success. See D-30.
- Success body is the DTO from `*-read-dto.ts` or `dtos/read/`: `UserProfile`, `UserLoginResponse`, `ReviewDto`, `ReviewPageDto`,
  `DeletedCountDto` (`{ deleted }`), `MenuDto`, `MenuConfigDto`, `MenuCategoryDto`, `MenuAddonDto`, `MenuProductDto`, `MenuPopupDto` (`GET /popup`: nullable).
- `GET /api/:clientPath/menu` applies weak ETag (`etag({ weak: true })`) inside `compress()` and retains CORS headers on `304` (D-74).
- `menu_config` has no HTTP `DELETE` route (deleted by client cascade); admin menu writes touch `menu_config.updated_at` only on actual changes (D-77).
- Menu bulk writes (`POST /bulk`, `PATCH /bulk`, `POST /delete`) cap batches at 100 and run atomically (D-78);
  category and addon `PATCH /bulk` stage colliding renames inside the transaction (D-79).
- `GET .../products` query: optional `categoryId` (`null` for uncategorized, positive int for one category, omitted for all).
- `POST .../categories/reorder` body: `{ ids: number[] }`; `POST .../products/reorder` body: `{ categoryId: number | null, ids: number[] }`
  (exact permutation of ids in scope).
- `POST .../products/:id/image` and `POST .../popup/image` set a `5 MiB + 64 KiB` route `limitBody` (D-36) and accept multipart `file` or `image`
  (not both, no extra fields, max 5 MiB, `jpeg`/`jpg`/`png`/`webp`/`avif`/`gif`, D-80).
- `PATCH .../popup` and `POST .../popup/image` upsert the popup row; `DELETE .../popup/image` clears `image` and sets `enabled: false`;
  both popup `DELETE` routes are idempotent `204` (D-82).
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

### menu (`routes/menu/errors/`)

Split per context (`menu.ts`, `config.ts`, `categories.ts`, `addons.ts`, `products.ts`, `popup.ts`; barrel `_index.ts`, D-76).

<!-- prettier-ignore -->
| Code | Status | Condition |
|---|---|---|
| `CLIENT_INACTIVE` | 403 | Public menu read for an inactive client |
| `CLIENT_NOT_FOUND` | 404 | Public menu read for an unknown `:clientPath` |
| `MENU_NOT_FOUND` | 404 | Active client has no `menu_config` row |
| `MENU_ALREADY_EXISTS` | 409 | `POST /admin/menu/config` when a `menu_config` row already exists |
| `CATEGORY_NOT_FOUND` | 404 | Category id absent or belongs to another client |
| `CATEGORY_NAME_TAKEN` | 409 | Case/trim-insensitive `nameEn` or `nameAr` collision within the menu |
| `ADDON_NOT_FOUND` | 404 | Addon id absent or belongs to another client |
| `ADDON_NAME_TAKEN` | 409 | Case/trim-insensitive `nameEn` or `nameAr` collision within the menu |
| `PRODUCT_NOT_FOUND` | 404 | Product id absent or belongs to another client |
| `PRICE_NOT_FOUND` | 404 | Price id on product sync absent or belongs to another product |
| `RELATED_PRODUCT_NOT_FOUND` | 404 | Related product id absent or belongs to another client |
| `CANNOT_RELATE_SELF` | 400 | Product `related` array includes the product's own id |
| `POPUP_IMAGE_REQUIRED` | 400 | Enabling popup (`enabled: true`) when no popup image is stored |
| `CURRENCY_REQUIRED` | 400 | `currency` not a string |
| `CURRENCY_TOO_SHORT` | 400 | `currency` empty after trim |
| `CURRENCY_TOO_LONG` | 400 | `currency` longer than 10 |
| `CATEGORY_ID_INVALID` | 400 | `categoryId` wrong type, non-positive integer, or invalid query value |
| `NAME_EN_REQUIRED` | 400 | `nameEn` not a string |
| `NAME_EN_TOO_SHORT` | 400 | `nameEn` empty after trim |
| `NAME_EN_TOO_LONG` | 400 | `nameEn` longer than 120 |
| `NAME_AR_REQUIRED` | 400 | `nameAr` not a string |
| `NAME_AR_TOO_SHORT` | 400 | `nameAr` empty after trim |
| `NAME_AR_TOO_LONG` | 400 | `nameAr` longer than 120 |
| `DESCRIPTION_EN_INVALID` | 400 | `descriptionEn` not a string |
| `DESCRIPTION_EN_TOO_LONG` | 400 | `descriptionEn` longer than 2000 |
| `DESCRIPTION_AR_INVALID` | 400 | `descriptionAr` not a string |
| `DESCRIPTION_AR_TOO_LONG` | 400 | `descriptionAr` longer than 2000 |
| `PRICE_REQUIRED` | 400 | `price` not a number |
| `PRICE_INVALID` | 400 | `price` negative, non-integer, or over `PG_INT_MAX` |
| `IS_AVAILABLE_INVALID` | 400 | `isAvailable` not a boolean |
| `BADGE_INVALID` | 400 | `badge` not `null`, `'new'`, or `'top'` |
| `PRICES_INVALID` | 400 | `prices` empty, over 100, invalid shape/discount/labels, or duplicate label/id |
| `ADDONS_INVALID` | 400 | `addons` invalid shape, over 100, or duplicate `addonId` |
| `RELATED_INVALID` | 400 | `related` invalid ids, over 100, or duplicate ids |
| `ENABLED_INVALID` | 400 | `enabled` not a boolean |
| `TARGET_URL_TOO_LONG` | 400 | `targetUrl` longer than 500 |
| `TARGET_URL_INVALID` | 400 | `targetUrl` not a string/null or not an `http:`/`https:` URL |
| `DELAY_SECONDS_INVALID` | 400 | `delaySeconds` negative, non-integer, or over `PG_INT_MAX` |
| `IMAGE_REQUIRED` | 400 | Image upload missing `file`/`image` field, non-file, or 0-byte file |
| `IMAGE_INVALID_TYPE` | 400 | Uploaded image MIME type not in `ALLOWED_IMAGE_MIME_TYPES` |
| `NO_IDS_PROVIDED` | 400 | `ids` empty on bulk delete |
| `TOO_MANY_IDS` | 400 | `ids` longer than 100 on bulk delete |
| `INVALID_IDS` | 400 | `ids` wrong type, non-positive integer, duplicate (reorder), or not exact permutation |
| `INVALID_INPUT` | 400 | Bad JSON/multipart, unknown or conflicting fields, empty patch, null byte, bad `:id`, bulk `items` validation |

### database

No feature errors. A failing `select 1` throws and becomes `GLOBAL_SERVER_ERROR`.

### global (`common/types/global-errors.ts`, used in `app.ts` and middleware)

<!-- prettier-ignore -->
| Code | Status | Condition |
|---|---|---|
| `GLOBAL_NOT_FOUND` | 404 | No route matched (`app.notFound`) |
| `GLOBAL_PAYLOAD_TOO_LARGE` | 413 | Body over 1 MiB on `/api/*`, or image upload over 5 MiB (body cap 5 MiB + 64 KiB) |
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

Source: `models/*.ts` and `models/menu/*.ts` (`Proj/drizzle.config.ts` scans `./backend/models/**/*.ts`; barrel `models/menu/_index.ts`, see D-65).
Snapshot `versions/meta/0016_snapshot.json` matches `clients`, `users`, and `reviews`. The 11 `menu_*` tables are defined in code and pending migration `0017`.
Application limits live next to each table (`CLIENT_LIMITS`, `USER_LIMITS`, `REVIEW_LIMITS`, `MENU_*_LIMITS`).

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

### menu_config (`models/menu/config.ts`)

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `client_id` | `varchar(50)` | no |  | Primary key; anchor for all menu tables (D-57) |
| `currency` | `varchar(10)` | no |  | Min 1 after trim |
| `updated_at` | `timestamp` | no | `now()` | Set by `MenuConfigRepository.update`/`touch` via `clock_timestamp()` (D-69) |

- Indexes: none beyond PK.
- CHECK: `ck_menu_config_currency_nonempty` (`length(trim(currency)) > 0`).
- Foreign key: `client_id` to `clients.id`, `ON DELETE cascade ON UPDATE cascade` (D-57).

### menu_categories (`models/menu/categories.ts`)

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key |
| `config_id` | `varchar(50)` | no |  |  |
| `name_en` | `varchar(120)` | no |  | Min 1 after trim |
| `name_ar` | `varchar(120)` | no |  | Min 1 after trim |
| `sort_order` | `integer` | no | `0` |  |

- Indexes: `ix_menu_categories_config` on `(config_id, sort_order, id)`; unique `ix_menu_categories_name_en` on `(config_id, lower(trim(name_en)))`;
  unique `ix_menu_categories_name_ar` on `(config_id, lower(trim(name_ar)))` (D-66).
- CHECK: `ck_menu_categories_name_nonempty`; `ck_menu_categories_sort_order` (`sort_order >= 0`).
- Foreign key: `config_id` to `menu_config.client_id`, `ON DELETE cascade ON UPDATE cascade` (D-57).

### menu_addons (`models/menu/addons.ts`)

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key |
| `config_id` | `varchar(50)` | no |  |  |
| `name_en` | `varchar(120)` | no |  | Min 1 after trim |
| `name_ar` | `varchar(120)` | no |  | Min 1 after trim |
| `price` | `integer` | no |  | Non-negative integer (D-63) |
| `is_available` | `boolean` | no | `true` |  |

- Indexes: `ix_menu_addons_config` on `(config_id, id)`; unique `ix_menu_addons_name_en` on `(config_id, lower(trim(name_en)))`;
  unique `ix_menu_addons_name_ar` on `(config_id, lower(trim(name_ar)))` (D-66).
- CHECK: `ck_menu_addons_name_nonempty`; `ck_menu_addons_price` (`price >= 0`, D-63).
- Foreign key: `config_id` to `menu_config.client_id`, `ON DELETE cascade ON UPDATE cascade` (D-57).

### menu_products (`models/menu/products.ts`)

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key |
| `config_id` | `varchar(50)` | no |  |  |
| `category_id` | `integer` | yes |  | Nullable for uncategorized products (D-61) |
| `name_en` | `varchar(120)` | no |  | Min 1 after trim |
| `name_ar` | `varchar(120)` | no |  | Min 1 after trim |
| `description_en` | `varchar(2000)` | no | `''` |  |
| `description_ar` | `varchar(2000)` | no | `''` |  |
| `image` | `varchar(500)` | no | `''` |  |
| `is_available` | `boolean` | no | `true` |  |
| `badge` | `varchar(20)` | yes |  | `BADGES`: `'new'`, `'top'` |
| `sort_order` | `integer` | no | `0` |  |

- Indexes: `ix_menu_products_config` on `(config_id, sort_order, id)`; `ix_menu_products_config_category` on `(config_id, category_id, sort_order, id)`;
  `ix_menu_products_category` on `(category_id)` (D-61).
- CHECK: `ck_menu_products_name_nonempty`; `ck_menu_products_badge` (`badge IS NULL OR badge IN ('new', 'top')`); `ck_menu_products_sort_order` (`>= 0`).
- Foreign keys: `config_id` to `menu_config.client_id` (`ON DELETE/UPDATE cascade`);
  `category_id` to `menu_categories.id` (`ON DELETE set null ON UPDATE cascade`, D-61).

### menu_product_prices (`models/menu/product-prices.ts`)

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key |
| `product_id` | `integer` | no |  | Owned by product; no `config_id` (D-59) |
| `name_en` | `varchar(60)` | yes |  | Paired with `name_ar` (D-62) |
| `name_ar` | `varchar(60)` | yes |  | Paired with `name_en` (D-62) |
| `price` | `integer` | no |  | Non-negative integer (D-63) |
| `discount` | `integer` | no | `0` | `0 <= discount <= price` (D-63) |
| `final` | `integer` | no | generated stored | `price - discount` (D-63) |
| `sort_order` | `integer` | no | `0` |  |

- Indexes: `ix_menu_product_prices_product` on `(product_id, sort_order, id)`;
  unique `ix_menu_product_prices_single_unlabeled` on `(product_id)` where `name_en IS NULL` (D-62).
- CHECK: `ck_menu_product_prices_name_pair`; `ck_menu_product_prices_name_nonempty`; `ck_menu_product_prices_price`; `ck_menu_product_prices_discount`;
  `ck_menu_product_prices_sort_order`.
- Foreign key: `product_id` to `menu_products.id`, `ON DELETE cascade ON UPDATE cascade` (D-59).

### menu_product_addons (`models/menu/product-addons.ts`)

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key (D-60) |
| `product_id` | `integer` | no |  |  |
| `addon_id` | `integer` | no |  |  |
| `is_barista_way` | `boolean` | no | `false` |  |
| `sort_order` | `integer` | no | `0` |  |

- Indexes: unique `ix_menu_product_addons_pair` on `(product_id, addon_id)` (D-60); `ix_menu_product_addons_product` on `(product_id, sort_order, id)`;
  `ix_menu_product_addons_addon` on `(addon_id)`.
- CHECK: `ck_menu_product_addons_sort_order` (`sort_order >= 0`).
- Foreign keys: `product_id` to `menu_products.id`, `addon_id` to `menu_addons.id`, both `ON DELETE cascade ON UPDATE cascade` (D-58, D-59).

### menu_product_related (`models/menu/product-related.ts`)

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key (D-60) |
| `product_id` | `integer` | no |  |  |
| `related_product_id` | `integer` | no |  | Must differ from `product_id` |
| `sort_order` | `integer` | no | `0` |  |

- Indexes: unique `ix_menu_product_related_pair` on `(product_id, related_product_id)` (D-60);
  `ix_menu_product_related_product` on `(product_id, sort_order, id)`; `ix_menu_product_related_target` on `(related_product_id)`.
- CHECK: `ck_menu_product_related_no_self` (`product_id <> related_product_id`); `ck_menu_product_related_sort_order` (`sort_order >= 0`).
- Foreign keys: `product_id` and `related_product_id` to `menu_products.id`, both `ON DELETE cascade ON UPDATE cascade` (D-58, D-59).

### menu_popups (`models/menu/popups.ts`)

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key (D-60) |
| `config_id` | `varchar(50)` | no |  | 1:1 per menu today (D-64) |
| `enabled` | `boolean` | no | `false` | Requires non-null `image` (D-64) |
| `image` | `varchar(500)` | yes |  | Non-empty if non-null |
| `target_url` | `varchar(500)` | yes |  | Non-empty if non-null |
| `delay_seconds` | `integer` | no | `1` |  |

- Unique index: `ix_menu_popups_config` on `(config_id)` (D-64).
- CHECK: `ck_menu_popups_delay` (`delay_seconds >= 0`); `ck_menu_popups_image_nonempty`; `ck_menu_popups_target_url_nonempty`;
  `ck_menu_popups_enabled_requires_image` (`NOT enabled OR image IS NOT NULL`, D-64).
- Foreign key: `config_id` to `menu_config.client_id`, `ON DELETE cascade ON UPDATE cascade` (D-57).

### menu_signatures (`models/menu/signatures.ts`)

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key (D-60) |
| `config_id` | `varchar(50)` | no |  |  |
| `product_id` | `integer` | no |  | Unique across signatures |
| `sort_order` | `integer` | no | `0` |  |

- Indexes: unique `ix_menu_signatures_product` on `(product_id)` (D-60); `ix_menu_signatures_config` on `(config_id, sort_order, id)`.
- CHECK: `ck_menu_signatures_sort_order` (`sort_order >= 0`).
- Foreign keys: `config_id` to `menu_config.client_id`, `product_id` to `menu_products.id`, both `ON DELETE cascade ON UPDATE cascade` (D-58).

### menu_pairings (`models/menu/pairings.ts`)

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key |
| `config_id` | `varchar(50)` | no |  |  |
| `price` | `integer` | no |  | Non-negative integer (D-63) |
| `discount` | `integer` | no | `0` | `0 <= discount <= price` (D-63) |
| `final` | `integer` | no | generated stored | `price - discount` (D-63) |
| `sort_order` | `integer` | no | `0` |  |

- Index: `ix_menu_pairings_config` on `(config_id, sort_order, id)`.
- CHECK: `ck_menu_pairings_price` (`price >= 0`); `ck_menu_pairings_discount` (`0 <= discount <= price`, D-63); `ck_menu_pairings_sort_order` (`>= 0`).
- Foreign key: `config_id` to `menu_config.client_id`, `ON DELETE cascade ON UPDATE cascade` (D-57).

### menu_pairing_items (`models/menu/pairing-items.ts`)

<!-- prettier-ignore -->
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `integer` | no | identity (always) | Primary key (D-60) |
| `pairing_id` | `integer` | no |  | Owned by pairing; no `config_id` (D-59) |
| `product_id` | `integer` | no |  |  |
| `quantity` | `integer` | no | `1` | `quantity >= 1` |
| `sort_order` | `integer` | no | `0` |  |

- Indexes: unique `ix_menu_pairing_items_pair` on `(pairing_id, product_id)` (D-60); `ix_menu_pairing_items_pairing` on `(pairing_id, sort_order, id)`;
  `ix_menu_pairing_items_product` on `(product_id)`.
- CHECK: `ck_menu_pairing_items_quantity` (`quantity >= 1`); `ck_menu_pairing_items_sort_order` (`sort_order >= 0`).
- Foreign keys: `pairing_id` to `menu_pairings.id`, `product_id` to `menu_products.id`, both `ON DELETE cascade ON UPDATE cascade` (D-58, D-59).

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
3. Add `repositories/<name>.ts`: a class of `static` methods taking `executor: DbExecutor = db` (D-67). Every client query filters on `clientId` (D-31).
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
| K-4 | stale | `versions/meta/*_snapshot.json` | Stale-terms grep: 6 hits, all `"admins"` in snapshots 0012-0014 (see details) |
| K-6 | dead code | `routes/users/service.ts` | `getClientUser`: `target.isMaster` never true (`ck_users_master_matches_client`) |
| K-7 | dead code | `repositories/users.ts` | `isMaster = false` filters are redundant given `ck_users_master_matches_client` |
| K-8 | dead code | `repositories/users.ts` | `getByUsername` option `includeMaster` is never true for any caller |
| K-9 | dead code | `routes/auth/service.ts` | `login`: null case of `client?.isActive` cannot occur for a non-master candidate |
| K-11 | security | `lib/token.ts` | No revocation: logout is a no-op, password change keeps tokens valid up to 2 h |
| K-12 | security | `routes/auth/service.ts` | Master ignores `is_active` of a client (D-12) |
| K-13 | security | `routes/users/service.ts` | Master vs tenant username uniqueness is code-only; races possible (K-27) |
| K-14 | security | `scripts/database.ts` | `reset` is guarded only by `--yes`; no environment check |
| K-15 | security | `routes/reviews/service.ts` | Public create reveals whether a client path exists and is active (D-34) |
| K-16 | security | `middleware/rate-limiter.ts` | No `store` option passed, library default used (see K-20) |
| K-17 | undocumented | `routes/*/controller.ts` | JSDoc omits global 404, 500, and default 413 (image routes document 413); `GET /health` omits 500 |
| K-18 | undocumented | `routes/users/service.ts` | Master `PATCH /admin/me` rename is checked against all tenant usernames |
| K-19 | undocumented | `models/`, `scripts/clients.ts` | Code-only rules: client id/path format, minimum lengths, lowercase usernames |
| K-20 | unverified | `hono-rate-limiter`, `hono/jwt` | Library defaults not verified beyond the call sites |
| K-21 | unverified | `versions/` | `generate`/`migrate` not run; snapshot 0016 compared by names and CHECK text only |
| K-22 | unverified | `Proj/backend` | No tests exist; only Zod issue codes were probed (temporary script, removed) |
| K-23 | undocumented | `versions/0011_mighty_magik.sql` | NOT NULL column without default fails on a non-empty `clients` (0001, 0002 too) |
| K-24 | mismatch | `scripts/users.ts` | `USAGE` lists `--permissions` for `master-create`; the command exits 102 |
| K-25 | mismatch | `common/returns.ts` | `code:check` first failed on Prettier here; owner fixed it; git shows it modified |
| K-27 | security | `routes/users/service.ts`, `scripts/users.ts` | Master/tenant uniqueness is code-only (was D-26); consequence: direct colliding tenant unreachable; races possible (K-13) |
| K-28 | unverified | `models/menu/`, `routes/menu/` | Menu models, repos, DTOs, and slices 1-6 exist; slices 7-8 and migration `0017` are pending |

Resolved:

- `K-2`: `script:menu` removed from `package.json`.
- `K-5`: `R2_*` env vars and `@aws-sdk/client-s3` are wired through `lib/r2.ts` (D-71).
- `K-10`: `USER_PERMISSIONS.menu` is checked by all admin menu routes (`routes/menu/controllers/{config,categories,addons,products,popup}.ts`).
- `K-26`: master no longer shadows colliding tenant users at login (`routes/auth/service.ts`; was D-16).

Housekeeping:

- `Docs/Backend.md` (workspace root): old backend doc, not used as a source; owner should delete it.

Details:

- K-4: `versions/meta/0012_snapshot.json` lines 76, 173; `0013_snapshot.json` lines 76, 193; `0014_snapshot.json` lines 76, 193.
  No `.ts` file has a hit. `versions/0012_*.sql` and `0015_*.sql` also name `admins`, as history.
- K-11: see D-8. K-13: tenant-tenant races hit `ix_users_username_per_client` and surface as `GLOBAL_SERVER_ERROR`.
- K-19: `ix_clients_path` and the primary key are the only database rules on `clients`; format is checked in `scripts/clients.ts` only.

Phase 3 checks with no findings:

- Routes: 52 router definitions across `routes/*/controller.ts` and `routes/menu/controllers/*.ts`; each mounted once in `app.ts`.
- Permission flags: every `requirePermission` argument matches a `USER_PERMISSIONS` name (`reviews`, `menu`, `manageUsers`).
- JSDoc vs service: every documented status/code is reachable, and every reachable feature code is documented, apart from K-17.
- Trust boundaries: `UserRepository.getById/update/listAll/getMaster/delete(id)` and all `ClientRepository` methods are trusted.
  Scoped routes call `getById` and `update` only for the caller's own id, or after `getClientUser` checks the client.
  `ReviewRepository` and all `repositories/menu/*` methods are tenant-scoped. No scoped route calls `listAll`, `getMaster`, or an unscoped `delete`.
  Login uses `getMaster` by design.
- Constraints used by code: `ck_users_language` (`LANGUAGES`), `ck_users_permissions_shape` (`ALL_USER_PERMISSIONS`),
  `ix_users_single_master`, `ix_clients_path`.
