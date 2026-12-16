# NovelVerse

A production-quality novel aggregation, reading, translation, and publishing platform.
Read, discover, and publish novels â€” with role-based access for readers, authors,
translators, moderators, and administrators.

## Stack

| Layer        | Choice                                                  |
| ------------ | ------------------------------------------------------- |
| Framework    | Next.js 16 (App Router) + React 19 + TypeScript         |
| Styling      | Tailwind CSS 4 + custom design tokens (dark premium)    |
| Database     | PostgreSQL + Prisma ORM (UUID primary keys)             |
| Auth         | Better Auth (email/password, optional Google OAuth)     |
| Validation   | Zod 4 (all API inputs)                                  |
| Search       | Meilisearch (typo tolerance, facets) + DB fallback      |
| Testing      | Vitest                                                  |
| Package mgr  | pnpm                                                    |

## Design tokens

Defined in `src/app/globals.css`:

- Background `#0D0F14` Â· primary `#9B7BFF` Â· secondary `#E5B86B`
- Text `#F4F2FA` Â· muted `#A1A5B3` Â· border `#303443`

## Architecture decisions

- **Prisma 6 (not 7).** Prisma 7 requires driver adapters and `prisma.config.ts`;
  Prisma 6 with the classic `prisma-client` generator keeps migrations and the
  client generation simple and stable on this toolchain.
- **Roles are a Prisma enum on `User.role`.** Authoritative checks re-read the role
  from the database in `src/modules/auth/session.ts` â€” the session cookie is never
  trusted for authorization. `Permission`/`RolePermission` tables exist for the
  Phase-8 admin permission editor.
- **Better Auth owns `Session`/`Account`/`Verification` tables.** Application
  models use UUID PKs and soft deletes (`deletedAt`) where noted.
- **API envelope.** Every REST route returns `{ success, data }` or
  `{ success:false, error:{ code, message } }` via `src/server/api/http.ts`, with
  Zod parsing and per-route rate limiting (`src/server/api/rate-limit.ts`).
- **Search: Meilisearch with a transparent database fallback.** Keyword
  queries (`q`) go through Meilisearch (`src/integrations/search/`) for typo
  tolerance, relevance ranking and genre facets; if the index is unconfigured
  or unreachable the same query runs against PostgreSQL and the response's
  `engine` field reports which backend served it. Owner/staff queries bypass
  the index (it only holds public, non-draft novels). The index is rebuilt
  zero-downtime via a temporary index + swap (`pnpm search:reindex`, also run
  by `pnpm db:seed`). With no `q`, catalog pages stay on indexed SQL.
- **Recommendations stay rule-based (ADR).** Genre affinity from bookmarks /
  progress + trending as the cold-start filler. Meilisearch has no native
  kNN/more-like-this query, so it would not improve on this; revisit when
  vector search lands.
- **Reading progress syncs across devices (and survives logouts).** Every
  8s (plus on tab hide/close) the reader POSTs scroll position to
  `POST /api/progress`; signed-in users get the row back on their next
  chapter open and the scroll position is restored with a "Resumed at X%"
  banner (percentage-based, so it survives different viewports). Guests
  persist the same payload in `localStorage` (capped at 50 chapters), so
  progress is never lost. `GET /api/progress[?novelId=]` exposes the saved
  rows. Chapter lists mark read chapters and the continue button shows
  your exact chapter + percentage.
- **Profile (`/me`) and Library (`/library`) are auth-only.** `/me` shows
  account details (name, email, role) and a reader-preferences form that
  PATCHes `PATCH /api/me/settings`. `/library` lists bookmarked novels
  (NovelGrid) and continue-reading entries (RecentlyReadRow). Both pages
  redirect guests to `/login`.
- **Author studio (`/author`) with Tiptap.** Auth-only: `/author` lists your
  novels, `/author/new` creates a draft (hidden from the catalog until it
  leaves DRAFT), and `/author/:id/edit` edits metadata + chapters. The
  chapter body editor is Tiptap (StarterKit) saving rich-text HTML back to
  `PATCH /api/novels/:id/chapters/:chapterId`. APIs:
  `POST/PATCH/DELETE /api/novels[/:id]` and
  `POST/PATCH/DELETE /api/novels/:id/chapters[/:chapterId]` â€” all
  ownership-checked server-side (403 for non-owners). Publishing workflow:
  DRAFT â†’ ONGOING/COMPLETED (status + visibility, timestamps stamped by
  `applyNovelStatus`/`applyChapterStatus`); chapter word counts and the
  novel's denormalized `chapterCount/wordCount/lastChapterAt` recompute on
  every chapter mutation (`recomputeNovelStats`).
- **Dynamic rendering for session-aware pages.** `(site)/layout.tsx` and the
  reader page export `force-dynamic`; static pages (e.g. `/genres`) are prerendered.
- **No dead links.** Navigation and footer only reference routes that exist.
  Deferred features (admin studio, notifications UI, PWA, â€¦) are wired only
  when their backend lands in a later phase.
- **Fanfic source imports (AO3, eFiction, Fiction.live, Wattpad, MTL
  adapters).** External fanfics come in through source adapters
  (`src/integrations/sources/`, the adapter key lives on `Source.adapter`).
  The AO3 adapter covers Archive of Our Own and the OTW-software archives
  (SquidgeWorld, Ad Astra, Superlove, ...): work metadata, tags, chapter index
  and adult-gate handling. The eFiction adapter covers the dozens of
  `viewstory.php` archives (configured per host): infobox metadata, TOC
  chapter lists, printable chapter text and age-warning gates. The
  Fiction.live adapter reads its JSON API (`/api/node`, chapter chunk
  ranges) and keeps prose while dropping reader posts. The Wattpad adapter
  uses the v3 story API plus server-rendered chapter pages (never
  `/apiv2/`, which Wattpad disallows). The MTL adapter covers
  machine-translated novel sites. All import metadata + chapter listings by
  default (`EXTERNAL_REFERENCE` with a link and attribution), and chapter
  text only when the source holds the `FULL_TEXT` capability *and* an admin
  confirms the redistribution rights (`AUTHORIZED_IMPORT` + a `ContentRight`
  row). Hosts are allowlisted from `AO3_BASE_URL` / `MTL_BASE_URL` /
  `EFICTION_HOSTS` / `FICTIONLIVE_BASE_URL` / `WATTPAD_BASE_URL` (plus
  `*_EXTRA_HOSTS`) and redirects are re-checked against the same list (SSRF
  guard). Imports dedupe on `SourceRecord` (source + external id) and are
  exposed at `POST /api/admin/import/:source` (`source:manage`).
- **Translation workflow.** Chapter translations move through a strict state
  machine (`DRAFT â†’ IN_REVIEW â†’ APPROVED â†’ PUBLISHED`, with reject/withdraw/
  reopen/unpublish edges; invalid moves return 409). Project status derives
  from chapter rows, not from a manually set field. Projects are visible only
  to their creator, the novel's owning author and reviewers; approve/reject
  require `translation:review` (admin or owner) and append a `TranslationReview`
  record. The reader serves published translations through `?lang=` and falls
  back to the original with a notice when a chapter is untranslated.
- **Community + moderation.** Reviews are one-per-user-per-novel (upsert) and
  authors can never review their own work; `Novel.ratingAvg/ratingCount`
  recompute from visible reviews only (seeded aggregates stand until the first
  real write). Comments are chapter- or novel-scoped with exactly one reply
  level (deeper replies flatten to the root) and states
  `VISIBLE/HIDDEN/REMOVED`: authors see their own hidden rows flagged, everyone
  else never does. Reports dedupe to one open report per reporter + target
  (409) and move through `OPEN â†’ REVIEWING â†’ RESOLVED/DISMISSED` (reopen
  allowed; invalid moves 409); closing a report notifies the reporter.
  Moderation actions (`HIDE/DELETE/RESTORE` on reviews/comments,
  `WARN/BAN/UNBAN` on users) are gated by `comment:moderate`/`report:handle`,
  write a `ModerationAction` + `AuditLog` row, and keep the denormalized
  counters in sync. Bans flip `User.status` to `SUSPENDED` and revoke every
  session immediately. The queue lives at `/moderation`.
- **Admin + dynamic permissions.** Effective permissions are the code
  defaults overlaid with `RolePermission` rows (the admin panel's source of
  truth once saved); resolution is cached per role and invalidated on write,
  so permission edits apply on the next request. `getCurrentUser()` carries
  the resolved set and gates go through `userHasPermission`/`requirePermission`
  â€” never the session cookie. `/admin` gates on any admin permission, with
  per-section checks for users (`user:manage`), takedowns (`takedown:handle`)
  and the audit log (`audit:view`); admins cannot edit their own role/status
  and a demotion that would empty the ADMIN role is refused. Copyright
  takedowns flow from a public, rate-limited `/takedown` form into a queue
  with audited `RECEIVED â†’ UNDER_REVIEW â†’ ACTIONED|REJECTED` decisions
  (never auto-removed). Notifications are per-user rows with a header bell
  and `/notifications` feed; report closes, moderation warnings/bans and
  seed events land there.

## Getting started

### Prerequisites

- Node.js 20+ Â· pnpm (`npm i -g pnpm`)
- Docker Desktop (Postgres, Redis, Meilisearch)

### Setup

```bash
pnpm install
docker compose up -d          # postgres :5433, redis :6379, meilisearch :7700
pnpm db:migrate               # prisma migrate dev
pnpm db:seed                  # demo users, genres, 11 novels, 98 chapters
pnpm dev                      # http://localhost:3000
```

> **Port note:** host Postgres runs on **5433** (5432 is occupied by another
> local instance). `.env` and `docker-compose.yml` both honor `POSTGRES_PORT`.

### Demo accounts

All passwords: `NovelVerse!2026`

| Email                     | Role        |
| ------------------------- | ----------- |
| admin@novelverse.test     | ADMIN       |
| author@novelverse.test    | AUTHOR      |
| reader@novelverse.test    | READER      |
| translator@novelverse.test| TRANSLATOR  |

### Scripts

```bash
pnpm dev          # development server
pnpm build        # production build
pnpm start        # serve production build
pnpm lint         # eslint
pnpm typecheck    # tsc --noEmit
pnpm test         # vitest
pnpm db:migrate   # apply migrations (dev)
pnpm db:seed      # seed demo data (+ rebuild the search index)
pnpm search:reindex  # rebuild the Meilisearch index from the database
```

## Environment

See `.env.example`. Notable keys:

- `DATABASE_URL` â€” Postgres connection string (port 5433 locally)
- `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL` â€” Better Auth
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` â€” optional; Google sign-in stays
  hidden until both are set
- `TRANSLATION_PROVIDER=mock` â€” translation provider stub for dev
- `MEILI_HOST` / `MEILI_MASTER_KEY` / `MEILI_INDEX_PREFIX` â€” Meilisearch;
  unset `MEILI_HOST` to run without search infrastructure (the API then
  serves database-backed results with `engine:"database"`)
- `AO3_BASE_URL` / `AO3_EXTRA_HOSTS` / `MTL_BASE_URL` / `MTL_EXTRA_HOSTS` /
  `EFICTION_HOSTS` / `FICTIONLIVE_BASE_URL` / `WATTPAD_BASE_URL` /
  `SOURCE_FETCH_DELAY_MS` / `SOURCE_USER_AGENT`
  â€” fanfic source importer: host allowlists, politeness delay and UA override
- `R2_*` / `REDIS_URL` â€” used in later phases

`.env` is gitignored; never commit secrets.

## Deploying (Render)

The repo ships a [Render Blueprint](https://render.com/docs/blueprint-spec) in
`render.yaml`: a Node web service plus PostgreSQL and Key Value (Redis).

1. Push this project to GitHub/GitLab/Bitbucket.
2. Render Dashboard → **New → Blueprint** → select the repository.
3. Apply. Render creates `novelverse`, `novelverse-db` and
   `novelverse-redis`, runs `prisma migrate deploy` on boot and serves
   Next.js on `https://<service>.onrender.com`.

Notes:

- `BETTER_AUTH_URL` / `NEXT_PUBLIC_SITE_URL` default to Render's
  `RENDER_EXTERNAL_URL`; set them only for a custom domain.
- On boot the app tops the catalog up to `BOOTSTRAP_CATALOG_TARGET`
  (default 520): fanfic metadata as external references (AO3 across its
  official front-ends, then Fiction.live), plus public-domain classics only
  while the catalog is empty. It is resumable across restarts and never
  stores fanfic chapter text without rights. Disable with
  `BOOTSTRAP_CATALOG=false`.
- Meilisearch, S3/R2 uploads and the BullMQ worker are not in the blueprint:
  the app degrades gracefully without them (database search fallback,
  manual cover URLs, in-process search sync).
- Free instances spin down when idle; the first request after that is slow.
- Add Google OAuth (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`) or R2
  storage in the Render dashboard when you need them.

## Project layout

```
prisma/            schema.prisma, migrations, seed.ts
scripts/           CLI scripts (search:reindex, env loader)
src/app/           App Router pages + API routes
src/components/    UI kit (ui/, novel/, reader/, layout/)
src/integrations/  search (Meilisearch client, index sync, fallback)
src/modules/       domain logic (novels, chapters, auth) + Zod schemas
src/server/        db client, api helpers, Better Auth config
tests/             vitest suites
workers/           BullMQ workers (later phases)
```

## Roadmap (phases)

1. ✅ Foundation, design system, schema, seed, homepage, catalog, novel details, reader
2. ✅ Catalog/search/rankings polish + Meilisearch (facets, typo tolerance, DB fallback)
3. ✅ Reader enhancements + reading progress sync (resume, guest persistence, sync status)
4. ✅ Auth flows, profile (/me), library (/library), bookmarks (nav + account menu wiring)
5. ✅ Author studio (Tiptap editor, drafts, publishing workflow)
6. ✅ Translation workspace (draft -> review -> publish workflow, glossary, reader editions via ?lang=)
7. ✅ Comments, reviews, reports, moderation (report queue, hide/restore/warn, audit trail)
8. ✅ Admin dashboard (users/roles/takedowns/audit), dynamic role permissions, notifications, ban/unban
9. ✅ Redis/BullMQ jobs, R2 uploads, PWA, observability
### Phase 9 notes (operational)

- **Search sync queue (Redis + BullMQ):** novel create/update/delete enqueues a search-sync job (src/server/queues/search-sync.ts). The worker (pnpm workers) consumes it and applies syncNovel (upsert or remove) so deletes/visibility downgrades cannot leave stale index entries. When Redis is unavailable or not configured the API falls back to the in-process sync (no silent data loss).
- **Rate limiting:** enforceRateLimit is async and uses a Redis-backed atomic sliding window when REDIS_URL is reachable, falling back to the in-process limiter otherwise (single-node safe, multi-instance ready). All call sites are awaited (guarded by 	ests/rate-limit-coverage.test.ts).
- **Uploads (S3/R2):** POST /api/uploads/presign returns a presigned PUT target (real R2/S3) or a server-proxy target for local loopback MinIO (CORS-limited). PUT /api/uploads/proxy streams bytes to S3 with user-scoped key validation. When storage is not configured the API returns 503 STORAGE_NOT_CONFIGURED and the UI keeps manual URL entry working. Local dev uses MinIO (docker compose up -d minio, see S3_* env vars).
- **PWA:** public/manifest.webmanifest, generated icons (public/icons/), and a minimal network-first service worker (public/sw.js, registered in production).
- **Observability:** structured JSON logs (src/server/observability/logger.ts), per-process counters at GET /api/metrics, and GET /api/health reports database/redis/search/storage checks.
