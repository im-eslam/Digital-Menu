# 898 Platform: agent rules

Read this before every task, then read the task brief.

## Project

Multi-tenant digital menu and review landing platform for independent cafes.
- **Static client UI config:** Lives in `clients/<id>/config.json` (resolved by subdomain `<id>.domain.com` or `?client=<id>` on `localhost`). Features know nothing about any client and receive parsed config via props.
- **Dynamic backend API (`backend/`):** Handles health checks, per-cafe admin auth/account management, and per-cafe customer reviews stored in PostgreSQL, using the explicit `Result<T>` / bilingual `AppError` / `handleResult` / `GlobalExceptionHandler` pattern.

In scope: landing page, review sheet + review API, admin & health backend APIs, states (loading, error, not-found).
Out of scope: menu and frontend admin dashboard UI. Do not build them.

## Stack

- **Frontend:** Vite, React 19, TypeScript (strict), Tailwind v4 (semantic tokens in `src/index.css`, overridden per client from `clients/`), wouter, React Aria Components, Vaul, TanStack Query.
- **Backend:** Node 24 (native TypeScript), Hono, `@hono/node-server`, Drizzle ORM, PostgreSQL (`pg`, configured via `.env` `DATABASE_URL`).
- **Fonts:** Montserrat (Latin), Cairo (Arabic).

## Approved dependencies

- **Frontend:** `react-aria-components`, `vaul` (review sheet only), `@tanstack/react-query` (`QueryClientProvider` only in `src/main.tsx`), `wouter`.
- **Backend:** `hono`, `@hono/node-server`, `drizzle-orm`, `pg`.
- Nothing else without asking. No `zod`, `bcryptjs` (use `node:crypto` `scrypt`), `dotenv` (use `process.loadEnvFile`), motion library, toast library, or icon library.

## Commands

- `npm run check`: `prettier --check . && oxlint && tsc -b` (frontend + backend). Must pass before you report done.
- `npm run build`: report the landing chunk and review-sheet chunk sizes, before and after your change.
- `npm run dev`: Vite dev server (port 5173, proxies `/api` to `:3000`).
- `npm run dev:api`: Hono API server (port 3000).
- `npm run db:start` / `npm run db:stop`: start or stop the local PostgreSQL instance (`data/pgdata`).
- `npm run db:migrate`: apply PostgreSQL schema migrations.
- `npm run db:admin -- <clientId> <username> <password>`: create or reset a cafe's admin user.

## Structure

### Frontend (`clients/` + `src/`)
- `clients/<id>/config.json`, `clients/index.ts`: raw per-client JSON configs (`theme`, `landing`, `review`) and subdomain resolver (`resolveClient`).
- `src/index.css`: the only stylesheet (semantic default tokens + mobile/a11y base rules).
- `src/main.tsx`, `src/App.tsx`: entry, `QueryClientProvider`, subdomain lookup, calling each feature's `parse*Config` validator, applying theme, routes, and review sheet open state.
- `src/features/<name>/`: vertical slice — owns `interface.ts` (config types + runtime validator), components, hooks, `api.ts`, and `strings.ts`. Features never import from `clients/` or other features.
- `src/lib/icons, i18n, router`: shared platform primitives. Do not change how these work.
- `src/lib/api`: fetch helper sending `X-Client-Id` and parsing backend bilingual `ErrorResponse` into `ApiError`.
- `src/lib/theme`: parses and applies semantic CSS color tokens (`--color-bg`, `--color-surface`, `--color-border`, `--color-muted`, `--color-ink`, `--color-accent`, `--color-tint`, `--color-primary`, `--color-primary-deep`, `--color-success`, `--color-error`, `--color-scrim`), `document.title`, and `theme-color`.
- `src/lib/validate`: minimal dependency-free JSON guards shared by feature `interface.ts` validators.

### Backend (`backend/`)
- `backend/common/results.ts`: `AppError` (`code`, `messageEn`, `messageAr`), `ErrorResponse`, `ErrorType`, and `Result<T>` (`Result.ok` / `Result.fail`). Services never throw for expected domain errors.
- `backend/common/controller.ts`: `handleResult` (maps `Result<T>` to HTTP status + `ErrorResponse` and logs by severity), `readJson`, and `resolveClientId`.
- `backend/common/exceptions.ts`: `GlobalErrors` and `globalErrorHandler` (`pg.DatabaseError` vs system crash).
- `backend/data/schema.ts`, `backend/data/db.ts`: Drizzle PostgreSQL tables (`admin_users`, `admin_sessions`, `reviews`) with `client_id`, `created_at`, `updated_at`, `deleted_at` soft-deletes, and partial active indexes.
- `backend/features/<name>/`: 4-file vertical slice (`errors.ts`, `dtos.ts`, `service.ts`, `controller.ts`) for `health`, `admin`, and `reviews`.

## Rules

1. No cafe name, URL, phone, handle, logo, or hex color in any frontend component or feature file under `src/`. All client data comes from `clients/<id>/config.json` passed as props.
2. Colors come only from semantic tokens (`src/index.css` defaults, overridden per client by `lib/theme`). Use `text-surface` on `primary`, never `text-white`. No hex, rgb, or raw white/black utilities in components.
3. Motion uses `duration-fast` (100ms), `duration-base` (250ms), `duration-slow` (500ms). No `@keyframes` on anything a gesture can touch. Use CSS transitions or springs only.
4. Never use `!important`.
5. Respect `prefers-reduced-motion` globally.
6. No `localStorage` except through `lib/i18n`.
7. Vaul and the review sheet load lazily and must not appear in the landing chunk. Prefetch the sheet after first paint when idle.
8. Keep every file simple, linear, and easy to read at a glance. Prefer plain functions over clever abstractions.

## Mobile, Sheet & Gestures, Design, and RTL

- Viewport meta: `width=device-width, initial-scale=1, viewport-fit=cover`. `theme-color` per color scheme.
- Inputs at least 16px. Never disable zoom.
- Hover styles only inside `@media (hover: hover) and (pointer: fine)`.
- Every tappable element has `:active` press feedback (100–160ms, ease-out).
- `100dvh` for sheet and app shell, `100svh` for landing hero. Safe-area padding via `env(safe-area-inset-*, 0px)`.
- Scroll regions and text inputs inside the sheet get `data-vaul-no-drag`.
- Logical properties (`ms`, `me`, `ps`, `pe`, `start`, `end`), directional icon flip (`rtl:-scale-x-100`), and `<bdi dir="ltr">` for LTR handles in RTL.

## How to work

1. Plan first. Produce a Plan artifact listing every file you will touch and why, plus any decision you need from me. Wait for approval before editing.
2. One task per run. Smallest diff (`ponytail`).
3. New non-trivial logic gets a self-check.
4. Done means: `npm run check` passes; the app runs; screenshots of changed screens in EN and AR at 390px and 1280px; a Walkthrough covering what changed, what you verified, and what you're unsure about.
