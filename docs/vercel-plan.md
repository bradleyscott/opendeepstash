# Vercel deployment plan

**Status:** deployed to Vercel production at <https://opendeepstash.vercel.app>. Implemented: Vercel Blob catalog + Blob state adapters (Upstash adapter optional), persistent discovery cursor, local + Vercel replenish endpoint logic, queue worker, catalog-index proxy, and PWA low-water trigger. Remaining: connect the Vercel GitHub integration for automatic push deploys, optional scheduled prewarm, and further source adapters.  
**Primary target:** Vercel Hobby  
**Fallback target:** Netlify Free credit plan  
**Scope:** personal, non-commercial use while on free plans

## 1. Target behavior

The deployment must provide **consumption-triggered replenishment**, not merely scheduled rebuilds.

```text
Learner moves through locally ranked lessons
  → PWA reaches its low-water mark for unseen lessons
  → PWA calls POST /api/replenish with no profile or behavioral data
  → Node Function checks the shared catalog reservoir
  → if below target, enqueue a replenishment job and return 202
  → Queue consumer discovers, validates, builds, and publishes new lessons
  → new immutable shards are written to public Blob storage
  → catalog index is updated atomically from the worker's perspective
  → PWA fetches the next shard and ranks it locally
```

The learner profile, ranking, seen-lesson history, saves, recall history, and offline content remain in the browser. The server only knows catalog and source-ingestion state.

## 2. Vercel services

| Need | Service | Notes |
|---|---|---|
| Static PWA | Vercel project/static delivery | Existing HTML/CSS/JS can be served without a framework. |
| Low-buffer endpoint | Vercel Function, Node.js runtime | `POST /api/replenish`; no Edge runtime because ingestion code uses Node APIs. |
| Background job | Vercel Queues | Producer is the Function; consumer is a private Function subscribed to `content-replenish`. Beta. |
| Catalog storage | Vercel Blob, public store | Public `index.json` and immutable shard JSON files. No learner data. |
| Cursors, locks, job state | Vercel Blob `state/` prefix (primary Hobby single-user) | Uses atomic create / `ifMatch` conditional writes for locks and cooldowns. No learner data. The Upstash Redis adapter remains available as an optional alternative for higher concurrency. |
| Optional prewarm/repair | Vercel Schedules | Start with a low-frequency prewarm only; not the primary trigger. Beta. |
| API secrets | Vercel Environment Variables | Service-side only. Never exposed in browser bundles or catalog files. |

Free-tier reference points checked 26 December 2026:

- Vercel Hobby: 1M Function invocations, 4 active CPU-hours, 360 GB-hours provisioned memory, 300 seconds maximum Function duration, 1 GB Blob storage, 10,000 Blob simple operations, 2,000 Blob advanced operations, 10 GB Blob transfer, 1M Queue API operations, 100 GB Fast Data Transfer, and 1M CDN requests per month. Schedules are Beta and Hobby can run every 15 minutes.
- Hobby is limited to personal or non-commercial use. Vercel's terms also permit model training on Hobby content by default; review that setting before hosting noncommercial-licensed material.
- Exceeding a Hobby resource can disable access to that resource for 30 days rather than generating an overage charge.

## 3. Runtime storage changes

The current Node ingestion code writes to the local filesystem. Serverless Functions do not have durable shared filesystem storage, so the Vercel implementation needs a storage port.

### Catalog repository interface

Add a provider-neutral interface, with two implementations:

- `LocalCatalogRepository` — existing filesystem behavior for local development and tests.
- `VercelBlobCatalogRepository` — reads/writes public Blob objects for the deployed service.

Required operations:

```text
readIndex()
writeImmutableShard(shardId, shardJson)
updateIndex(indexJson)
readState() / updateState()       # small state objects under the Blob state/ prefix (or optional Upstash)
```

Publication order:

1. Write the new immutable shard to Blob.
2. Update `index.json` to reference it.
3. Update reservoir state in the state store.

If the worker fails after step 1, the old `index.json` remains valid and the unindexed shard is harmless. A later run can reuse or overwrite the unreferenced shard. Use an atomic Blob lock (or optional Redis lock) to prevent concurrent index updates.

### HTTP cache

`src/ingestion/http.js` currently caches API responses in `.cache/`. In Vercel Functions:

- Use an in-memory short cache only within a single job, or
- Store reusable HTTP responses in the state/cache store with a short TTL, or
- Disable cross-job HTTP caching for the first deployment.

Do not rely on the local `.cache/` directory in production.

### Catalog URLs

The PWA keeps requesting `/catalog/index.json` (or `/catalog/shard-*.json` in local mode). For the deployed app:

- Blob uploads use store-relative paths under `CATALOG_BLOB_PREFIX` (default `catalog`). The repository discovers the public Blob base from existing metadata or a one-time probe; `CATALOG_PUBLIC_BASE_URL` is an optional override.
- `vercel.json` rewrites `/catalog/index.json` to the tiny `/api/catalog-index` Function, which reads `catalog/index.json` from Blob via the SDK and returns it uncached. Blob shard references are absolute public Blob URLs.
- Do not proxy every shard through a Function; direct public Blob delivery stays inside free-plan allowances.
- Keep shard filenames immutable. Blob publication uses content-hashed shard URLs so rebuilt catalogs never serve stale cached shards; `index.json` is the only mutable catalog object.

## 4. Replenishment endpoint and worker

### `POST /api/replenish`

Input is intentionally minimal and profile-free:

```json
{
  "requestedCount": 20,
  "reason": "low-buffer"
}
```

Server behavior:

1. Validate request shape and request size.
2. Check the active-refill/cooldown state in the state store.
3. If reservoir is above the low-water threshold, return `200 { queued: false }`.
4. If a refill is already active, return `202 { queued: false, active: true }`.
5. Otherwise, use an idempotency key/cooldown and enqueue one `content-replenish` job.
6. Return `202` immediately; never run ingestion in the request/response path.

Add a lightweight rate limit or cooldown in the state store so repeated client requests cannot fan out jobs. No recommendation profile, lesson history, or user identifier is sent.

### Queue consumer

The private consumer function should:

1. Acquire a short-lived lock with a TTL.
2. Load the source discovery cursor from the state store.
3. Fetch a bounded number of new candidates from allowlisted adapters.
4. Validate rights, quality gates, and duplicates.
5. Transform deterministic lessons.
6. Write shards and update `index.json` in Blob.
7. Update the cursor and reservoir counts.
8. Release the lock in a `finally` block.

Keep each job small enough for a Hobby Function's 300-second limit and CPU budget. Start with one source batch per job and cap lessons per job (for example, 20).

### State keys

Suggested keys:

```text
content:lock                 # SET NX + TTL
content:refill:last-requested
content:refill:active
content:index-version
source:wikipedia:cursor
source:stats-nz:cursor
catalog:ready-count
catalog:published-ids
catalog:rejected-ids
```

Keep counters and cursors small. Content bodies belong in the catalog shards, not the state store. Do not store learner identifiers or events here. On the Hobby single-user deployment these state objects live under the same public Blob store's `state/` prefix; they contain only cursors, published/rejected IDs, locks, and job summaries.

## 5. PWA changes

Add a local buffer monitor to the PWA:

- Count unseen eligible lessons currently loaded.
- Default low-water mark: `8` unseen lessons.
- Default target reservoir: `40` unseen lessons.
- When the count reaches low water:
  - Debounce requests so one low-buffer crossing sends one request.
  - `POST /api/replenish` without profile data.
  - Continue showing local content while waiting.
- Fetch the ready shard from the public catalog when available.
- Keep already displayed lessons stable; never reorder the current feed from a background refresh.
- If no new shard is available quickly, continue with existing content and show a non-blocking status. When exhausted, show a clear caught-up/review state; do not lower quality gates to fill the feed.

The PWA should treat `/api/replenish` as optional infrastructure: local/demo mode and offline reading must continue working when the endpoint is unavailable.

## 6. Vercel configuration shape

A future `vercel.json` should configure:

- Node.js runtime for the endpoint and queue consumer.
- The `content-replenish` queue consumer trigger for the private worker Function.
- An optional low-frequency scheduled prewarm/repair job.
- Any static rewrites needed for clean SPA routing, without proxying Blob catalog shards through Functions.

Dependencies expected for implementation:

- `@vercel/blob` for public catalog storage and state objects.
- `@vercel/queue` for sending and consuming Queue messages.
- `@upstash/redis` only if the optional Upstash state adapter is selected instead of Blob.
- `@vercel/schedules` only if a configured prewarm schedule needs SDK access.

The static browser code should not import any server SDKs.

## 7. Environment variables

Set these in Vercel project settings, never in Git:

```text
BLOB_READ_WRITE_TOKEN         # created automatically when Blob is connected to the project
CATALOG_BLOB_PREFIX           # optional store-relative prefix; default: catalog
STATS_NZ_API_KEY              # optional until live Stats NZ ingestion is enabled
CATALOG_PUBLIC_BASE_URL       # optional override; repository derives it from Blob metadata
```

Optional only if using the Upstash adapter instead of Blob state: `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.

Future source keys follow the same rule. Preview/production separation should use separate Blob resources or prefixes.

## 8. Free-plan operating budget

Vercel Hobby is expected to be enough for personal use if replenishment is batched:

- Use only text, JSON, and small charts in Blob for the initial build.
- Do not store video, audio, or large images in Blob; use official embeds/streaming.
- Limit ingestion to one small batch per queue job; avoid one job per lesson.
- Write a new shard once; update `index.json` once per successful batch.
- Avoid rewriting all shards on every ingest.
- Set source adapter request timeouts, limited retries, and a hard maximum candidate count per job.
- Keep the optional prewarm at a low frequency (at most a few times per day to start).
- Monitor Blob advanced operations (2,000/month), Blob storage (1 GB), active CPU (4 hours/month), and Fast Data Transfer (100 GB/month).

Netlify remains a fallback because the endpoint contract is provider-neutral. On Netlify, `POST /api/replenish` can call a Background Function, catalog writes can use Netlify Blobs, and state can use Blobs or the optional Upstash adapter. Netlify Free's 300-credit monthly hard limit makes it less suitable for frequent ingestion or frequent production deploys.

## 9. Implementation sequence

1. Add a provider-neutral catalog repository and Blob/Upstash state adapters; keep local filesystem tests working.
2. Refactor ingestion output from `writeCatalog` filesystem calls to the repository interface.
3. Add Vercel Blob repository and `POST /api/replenish` with queue producer.
4. Add queue consumer with locking, dedupe, batch limits, and state updates.
5. Add incremental discovery cursors (start with Wikipedia; then Stats NZ and other allowlisted sources).
6. Add the PWA low-water trigger and status/fallback behavior.
7. Add optional prewarm schedule and deployment documentation.
8. Verify Hobby usage after a small private deployment before enabling public access.

## 11. Current deployment state

- **Project:** `opendeepstash` on Vercel Hobby team `bradleyscotts-projects`.
- **Production URL:** <https://opendeepstash.vercel.app>.
- **Source repository:** <https://github.com/bradleyscott/opendeepstash> (public).
- **Storage:** one connected public Vercel Blob store, `opendeepstash-catalog`; `BLOB_READ_WRITE_TOKEN` is injected automatically for all environments.
- **State:** Blob state objects under `state/`; no Upstash resource is required for this single-user deployment.
- **Protection:** Vercel Authentication/SSO protection is disabled for public access.
- **Git automation:** the Vercel GitHub integration is not installed for this team yet, so pushes do not auto-deploy until that integration is connected. Deploy production manually from `main` through Vercel MCP/API after each push.
- **Queue topic:** production uses `content-replenish-v2`; the earlier `content-replenish` topic was retired after it remained bound to an old deployment. A queued message binds to the deployment that was current when it was enqueued, so avoid deploying while a refill is running; retries from the retired topic continue hitting an old deployment until queue retention expires.
- **Catalog presentation:** Wikipedia presentation v6 generates concise idea cards (`Overview`, `Idea 2 of 4`), mixed deterministic self-checks, curated Featured-article topic discovery, and optional Wikimedia Commons images on any idea card when that section has an image and the license/creator check passes. Old Wikipedia lessons are filtered out on rebuild.
- **Additional sources:** `src/ingestion/web-sources.js` handles allowlisted HTML sources using `src/ingestion/html.js` (NASA Space Place, USGS, NOAA Ocean Service, NASA SVS, DOC with custom template extraction, NIWA, LINZ, GeoNet, MfE, Education Counts). `src/ingestion/noncommercial-sources.js` contains opt-in Te Ara/NZHistory/OpenStax/MIT OCW configs. `src/ingestion/gutenberg.js` strips Project Gutenberg boilerplate and advances an essay cursor. `src/ingestion/embed-sources.js` handles PhET official iframes, allowlisted YouTube API metadata/embeds, and Te Papa metadata links.
- **Data-source status:** raw table-dump lessons are not feed lessons. Stats NZ and OWID automatic replenishment are disabled and their source IDs are retired (`RETIRED_SOURCE_IDS = ['stats-nz', 'ourworldindata']` in `src/catalog/retire.js`; the worker runs a retirement cleanup pass first). `src/ingestion/ourworldindata.js` and the Stats NZ adapter remain as reference implementations for a future curated single-question data-story format with a designed comparison/trend visual and source context.
- **Source lanes:** `SOURCE_LANES` defaults to `main`; noncommercial and embed sources require explicit `SOURCE_LANES=main,noncommercial,embed` (or a subset). Credentialed adapters fail closed when `YOUTUBE_API_KEY` or `TEPAPA_API_KEY` is absent; the historical Stats NZ adapter still needs `STATS_NZ_API_KEY` but is not run automatically.
- **Age/content policy:** `content-policy.js` is shared by the browser catalog client and ingestion adapters. The default feed excludes child/young-student-targeted lessons (NASA Space Place, USGS Water Science School, craft/activity pages) and mature-topic lessons (sexual content, explicit violence/self-harm, weapons instructions). Previously published lessons are filtered client-side when loaded, so no catalog rewrite is needed; new ingestion skips them too. The Tune feed sheet notes the filter.
- **Known fetch blockers:** environment.govt.nz, educationcounts.govt.nz, teara.govt.nz, nzhistory.govt.nz, and linz.govt.nz can serve anti-bot challenge responses to unattended requests; their adapters fail closed and are retried only when queued again rather than publishing partial content.
- **Multi-adapter publishing:** `runReplenishmentJob` wraps the catalog repository in an in-job buffer so several source adapters can publish in one run without a later adapter overwriting earlier output from a stale cached index. The worker runs a retirement cleanup pass first so disabled-source lessons are removed from the catalog.
- **Catalog seeding:** the production worker publishes the generated Blob catalog; local `npm run ingest:wikipedia` uses local cache/catalog only. Blob shards are content-hashed and immutable; `catalog/index.json` is the only mutable catalog object.
- **Ignore-rule gotcha:** `.vercelignore` entries must be root-anchored (for example `/catalog/`), not bare `catalog/`, because a bare pattern also excludes `src/catalog/` from browser and Function bundles.
- **Blob state gotcha:** public Blob reads can be CDN-cached for up to 60 seconds even with `useCache: false`. Expired state locks are therefore force-replaced rather than conditionally overwritten, and the PWA keeps polling catalog refresh for about five minutes after triggering a refill.

## 10. Upgrade triggers

Move to Vercel Pro (or reconsider Cloudflare) when any of these become true:

- The project becomes commercial or includes ads/payments.
- The catalog exceeds 1 GB or Blob advanced operations approach 2,000/month.
- Active CPU approaches 4 hours/month or jobs need more than 300 seconds.
- Multiple active users require more than a few ingestion jobs per day.
- The project needs higher availability, longer retention, stronger support, or non-Beta scheduling/queue behavior.
