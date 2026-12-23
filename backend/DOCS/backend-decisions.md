# Backend decisions

Decision log, derived from the code in `Proj/backend/`. Paths are relative to `Proj/backend/`. Reference: [backend.md](backend.md).
"Rationale not documented in code." means no comment, JSDoc, or SQL states a reason.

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
- **Consequence:** Server, `drizzle.config.ts`, and every script refuse to start with a missing variable, including the unused `R2_*` ones.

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
- **Why:** Rationale not documented in code.
- **Where:** `routes/auth/service.ts` (`AuthService.login`).
- **Consequence:** Reversing it tells anyone, without a password, whether a client path exists and is disabled.

### D-16: Login tries the master username first, on any client path

- **Decision:** If the typed username equals the master's, the master is the candidate; otherwise the tenant user for that path is looked up.
- **Why:** Rationale not documented in code.
- **Where:** `routes/auth/service.ts` (`AuthService.login`); `repositories/users.ts` (`getMaster`).
- **Consequence:** Master usernames must never collide with tenant usernames (see D-26) or the tenant user could not log in.

### D-17: Login password is only length-bounded at 1..72

- **Decision:** `loginInputSchema.password` is `min(1).max(72)` while create/update use `min(10).max(72)`.
- **Why:** Rationale not documented in code.
- **Where:** `routes/auth/dtos/auth-write-dto.ts`; `routes/users/dtos/user-write-dto.ts` (`userPasswordSchema`).
- **Consequence:** Applying the 10-character minimum to login would return validation errors instead of `INVALID_CREDENTIALS` for short passwords.

### D-18: Logout is a no-op

- **Decision:** `POST .../admin/logout` returns 204 without reading the token.
- **Why:** Rationale not documented in code.
- **Where:** `routes/auth/controller.ts` (`logout`).
- **Consequence:** Logout does not invalidate a token; clients must discard it.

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
- **Why:** Rationale not documented in code.
- **Where:** `routes/users/service.ts` (`UsersService.create`, `update`, `delete`).
- **Consequence:** Without it, a tenant user with `manageUsers` could mint or edit users with more permissions than their own.

### D-23: `/admin/users/:id` cannot target oneself

- **Decision:** `update` and `delete` fail with `CANNOT_UPDATE_SELF` / `CANNOT_DELETE_SELF` when the target is the actor.
- **Why:** Rationale not documented in code.
- **Where:** `routes/users/service.ts` (`update`, `delete`).
- **Consequence:** A user could change their own permissions or delete themselves through the management route.

### D-24: Self-service edits cannot change permissions; password change needs the current password

- **Decision:** `updateProfileInputSchema` has no `permissions`; changing the password requires `currentPassword`, verified before username availability.
- **Why:** Rationale not documented in code.
- **Where:** `routes/users/dtos/user-write-dto.ts`; `routes/users/service.ts` (`updateProfile`).
- **Consequence:** Allowing `permissions` on `/me` is a privilege-escalation path; skipping the check lets a stolen token change the password.

### D-25: Tenant user routes never return or touch the master

- **Decision:** `getClientUser` rejects rows with another `clientId` or `isMaster`; `listByClient` and scoped `delete` filter on client and `isMaster = false`.
- **Why:** Rationale not documented in code.
- **Where:** `routes/users/service.ts` (`getClientUser`); `repositories/users.ts` (`listByClient`, `delete`, `getByUsername`).
- **Consequence:** Removing the scope lets a tenant admin read, edit, or delete users of other clients or the master.

### D-26: Username uniqueness across master and tenants is enforced in code only

- **Decision:** `assertUsernameAvailable` and the CLI call `isUsernameTaken(..., { includeMaster: true })` before insert/rename.
- **Why:** Rationale not documented in code (the database only has per-client uniqueness, see D-42).
- **Where:** `routes/users/service.ts` (`assertUsernameAvailable`); `scripts/users.ts` (`assertTenantUsernameAvailable`, `assertMasterUsernameAvailable`).
- **Consequence:** A tenant user named like the master becomes unreachable at login (see D-16); concurrent creates can still race.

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

### D-29: No-op updates return the current row without writing

- **Decision:** `diffUserFields` builds a patch of changed fields only; an empty patch with no password returns the current user.
- **Why:** Rationale not documented in code.
- **Where:** `routes/users/service.ts` (`diffUserFields`, `updateProfile`, `update`).
- **Consequence:** `updated_at` is not bumped and a same-username rename does not hit the availability check.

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

### D-36: Fixed middleware order, 1 MiB body cap under `/api/*`

- **Decision:** `requestId` and `secureHeaders` on `*`; CORS, then `limitBody(1 MiB)` on `/api/*`; then routers.
- **Why:** Rationale not documented in code.
- **Where:** `app.ts`; `middleware/body-limit.ts` (`limitBody`).
- **Consequence:** Moving the limit after the routers lets handlers read oversized bodies; failures return `GLOBAL_PAYLOAD_TOO_LARGE`.

### D-37: CORS is an allow-list from `CORS_ORIGINS` with credentials

- **Decision:** `cors({ origin: env.corsOrigins, credentials: true, ... })` on `/api/*`, exposing `Retry-After`.
- **Why:** Rationale not documented in code.
- **Where:** `app.ts`; `lib/env.ts` (`CORS_ORIGINS`).
- **Consequence:** An origin missing from the list is blocked by browsers; `Retry-After` would be unreadable to clients without the expose header.

### D-38: Compression applies only to the admin review list path

- **Decision:** `compress()` is mounted on `/api/:clientPath/admin/reviews` only.
- **Why:** Rationale not documented in code.
- **Where:** `app.ts`.
- **Consequence:** Other responses are sent uncompressed; the `/admin/reviews/:id` path does not match.

### D-39: All client-scoped routes carry `:clientPath` under `/api`; admin routes use `/admin/`

- **Decision:** Routers are mounted at `/api`; routes use `/:clientPath/admin/...` and public review create uses `/:clientPath/review`.
- **Why:** Rationale not documented in code (the `/admin/` prefix is intentional, per the task).
- **Where:** `app.ts`; `routes/*/controller.ts`.
- **Consequence:** The client for a request is always derived from the URL and then checked against the token (see D-11).

### D-40: Server shuts down gracefully on SIGINT/SIGTERM

- **Decision:** Both signals call `server.close` and exit 0, or 1 on a close error.
- **Why:** Rationale not documented in code.
- **Where:** `server.ts` (`shutdown`).
- **Consequence:** Without it, in-flight requests are cut when the process is stopped.

## Schema

### D-41: `ck_users_master_matches_client`: master if and only if `client_id` is NULL

- **Decision:** CHECK `is_master = (client_id IS NULL)`.
- **Why:** Rationale not documented in code.
- **Where:** `models/users.ts` (`ck_users_master_matches_client`); migrations `0013`, `0015`.
- **Consequence:** Tenant rows can never be master and master never has a client; several `isMaster = false` filters rely on it (K-6, K-7).

### D-42: Per-client username uniqueness and a single master via partial unique indexes

- **Decision:** `ix_users_username_per_client` is unique on `(client_id, username)` for tenant rows (`client_id IS NOT NULL`);
  `ix_users_single_master` allows one row where `is_master`.
- **Why:** Rationale not documented in code.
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
- **Why:** Rationale not documented in code.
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

### D-52: CLI commands validate all inputs before reading the database

- **Decision:** `create` and `edit` validate usernames, passwords, languages, permissions, ids, paths, and names first, then look up rows.
- **Why:** Rationale not documented in code.
- **Where:** `scripts/users.ts` (`create`, `edit`, `masterEdit`); `scripts/clients.ts` (`create`, `edit`).
- **Consequence:** Bad input is reported as an invalid-input exit code rather than as `client_not_found` or `user_not_found`.

### D-53: `database reset` drops both the `drizzle` and `public` schemas

- **Decision:** `resetSchema` runs `DROP SCHEMA IF EXISTS drizzle CASCADE`, same for `public`, then `CREATE SCHEMA public`.
- **Why:** Rationale not documented in code (the script prints "Run ... migrate to rebuild the tables").
- **Where:** `repositories/database.ts` (`resetSchema`); `scripts/database.ts` (`reset`).
- **Consequence:** Dropping only `public` would leave the `drizzle` schema in place, so a rebuild would not start from a clean state.

### D-54: Connection attempt timeout is set to 2 seconds in app and drizzle-kit

- **Decision:** `setDefaultAutoSelectFamilyAttemptTimeout(2_000)` in `lib/db.ts` and `scripts/database.ts`; drizzle-kit gets the matching `NODE_OPTIONS` flag.
- **Why:** Rationale not documented in code.
- **Where:** `lib/db.ts`; `scripts/database.ts` (`runDrizzleKit`).
- **Consequence:** The per-address connection attempt timeout reverts to the Node default in the app, or in drizzle-kit if only one side is changed.

### D-55: The master user has no permission options in the CLI

- **Decision:** `master-create` and `master-edit` do not accept `--permissions`; master relies on the `isMaster` bypass.
- **Why:** The usage text marks `--permissions` as "Tenant create only" / "Tenant edit only".
- **Where:** `scripts/users.ts` (`COMMANDS`, `USAGE`); `routes/auth/service.ts` (`hasPermissions`).
- **Consequence:** Passing `--permissions` to a master command exits 102.

### D-56: Several migrations destroy data

- **Decision:** `0012` deletes soft-deleted admin rows; `0013` drops ten menu tables (`CASCADE`); `0015` drops `admins`, creates `users`, copies no rows.
- **Why:** Rationale not documented in code.
- **Where:** `versions/0012_rename_admin_users_to_admins.sql`, `versions/0013_sticky_mystique.sql`, `versions/0015_admins_to_users.sql`.
- **Consequence:** Applying these to a database with data removes it; they are not reversible.
