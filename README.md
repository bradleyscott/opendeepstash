# OpenDeepstash prototype

A dependency-free, mobile-first PWA exploring a simple idea: **what if a short-form feed optimized for learning rather than watch time?**

**Live deployment:** <https://opendeepstash.vercel.app>  
**Source:** <https://github.com/bradleyscott/opendeepstash>

This is a working interaction prototype, not a production learning platform. It was created alongside the product and technical research in [`docs/research.md`](docs/research.md), the confirmed choices in [`docs/decisions.md`](docs/decisions.md), the automated-source allowlist in [`docs/initial-sources.md`](docs/initial-sources.md), and the deployment plan in [`docs/vercel-plan.md`](docs/vercel-plan.md).

## Run

Requires Node.js 20 or newer. Install dependencies once, then start the local server:

```sh
npm install
npm run dev
```

Open <http://localhost:4173>. Use a mobile viewport or a phone-sized browser window for the intended experience.

```sh
npm test
```

## Ingest trusted content

Generated catalog files are written to `catalog/` and intentionally ignored by Git. The browser falls back to the bundled demo lessons when no generated catalog exists.

```sh
# Advance Wikipedia discovery and merge new lessons into the local catalog
npm run ingest:wikipedia

# Run the automated source adapters (Stats NZ is retired from automatic replenishment)
npm run ingest

# Historical Stats NZ adapter (retired from the feed until redesigned; key required)
STATS_NZ_API_KEY=... npm run ingest:stats-nz
```

Wikipedia ingestion now walks allowlisted Featured-article category pages using a persisted cursor in `.cache/ingestion-state.json`. It skips already published/rejected titles, merges new lessons into the existing catalog, and publishes in deterministic 20-lesson shards. Running the command again advances to new material instead of rebuilding the same lessons.

Create a Stats NZ subscription key at <https://portal.apis.stats.govt.nz/how-to-subscribe>. Keys are read only from `STATS_NZ_API_KEY`, never written into catalog files or browser code. See `.env.example` for the expected variable name. The Stats NZ adapter is retired from automatic replenishment because raw table-dump lessons did not fit the feed; the adapter, `content/stats-nz-series.json`, and the future OWID grapher adapter remain for a curated single-question data-story format.

## Consumption-triggered replenishment

The PWA tracks remaining unseen lessons locally. When eight or fewer remain, it asks for another catalog shard, or sends a profile-free `POST /api/replenish` with `{ requestedCount, reason }`. It never sends its topic profile, history, or recommendation state.

- **Local development:** `npm run dev` serves `/api/replenish` and runs the replenishment job in-process. Progress is logged in the terminal; a completed batch updates `catalog/` and `.cache/ingestion-state.json`.
- **Vercel:** `api/replenish.js` checks cooldown/active locks in the state store and publishes a `content-replenish` Queue message; `api/ingest-worker.js` consumes the job, runs the source adapters, and writes immutable shards plus `index.json` to public Vercel Blob. `api/catalog-index.js` exists only to serve the uncached index through the `/catalog/index.json` rewrite; shards are fetched directly from Blob.
- **State:** On Hobby/single-user, Vercel Blob `state/` objects hold cursors, published/rejected IDs, locks, and the last job summary using conditional writes. An optional Upstash Redis adapter remains available. No learner data is stored there.

The queue consumer and endpoint service logic are tested with in-memory and fake-Blob stores. A live Vercel deployment still requires the Vercel project, Blob store, and environment variables from `docs/vercel-plan.md`.

## What works

- Vertical, snap-based lesson feed with nested horizontal lesson pages.
- Short video, CSS/SVG motion lessons, paginated explanations, quizzes, and an interactive compound-growth model.
- Local personalization from topic choices, saves, “more/less,” completion, bounded dwell time, skips, quiz/recall results, and self-rated recall confidence.
- Progressive generated-catalog loading in ranked batches when the learner gets close to the end, with catalog-index refresh for newly appended shards and low-water replenishment requests.
- Concise source cards: up to four key-idea pages per lesson, each with a lead sentence and at most one short supporting sentence; full text remains available through continuous reading and the source link.
- Visible question-led hook cards (the source question and answer appear together), deterministic guess-the-number on later cards, big-number stat cards, tap-to-zoom licensed images, “Keep exploring” rabbit-hole chips, compact expandable provenance, and subtle card/reveal motion.
- Wikipedia lead and section images when Wikimedia Commons reports a reusable license and creator, shown with credit, license, and file-page links.
- Mixed deterministic self-recall checks cut from unchanged source material: fill-in-the-gap plus heading/sentence matching, followed by Again / Almost / Got it ratings.
- Default general-audience content filter: hides lessons aimed at children or young students (for example NASA Space Place, USGS Water Science School, craft/activity pages) and mature-topic lessons (sexual content, explicit violence/self-harm, weapons instructions), while keeping ordinary history and science topics. Existing catalog lessons are filtered client-side too.
- Main-lane source variety: Wikipedia, NASA SVS, DOC, NIWA, LINZ place-name stories, GeoNet, NOAA Ocean Service, Project Gutenberg public-domain texts, and configs for MfE / Education Counts where public sites permit automated access. NASA Space Place and USGS Water Science School remain allowlisted but are filtered as child/student-targeted.
- Opt-in lanes: `SOURCE_LANES=main,noncommercial,embed` enables CC BY-NC sources (Te Ara, NZHistory, OpenStax, MIT OCW) plus official embed/metadata sources (PhET, allowlisted YouTube channels via API key, Te Papa collection metadata via API key). Default is `main` only.
- Optional credentialed sources: trusted YouTube (`YOUTUBE_API_KEY`) and Te Papa metadata (`TEPAPA_API_KEY`); missing keys fail closed with a skipped status. Stats NZ is retired from automatic replenishment.
- Data-table pages for data-oriented sources are reference views, not automatic feed lessons; Stats NZ and OWID auto-ingestion are disabled until a curated single-question data-story format with a designed visual is built.
- Topic diversity penalties and an adjustable exploration setting.
- “Why this?” explanations, an inspectable learning profile, saved lessons, and full local reset.
- Browser local storage only: no account, analytics, backend, or remote behavioral events.
- Installable app manifest, offline application shell, visible Previous/Next controls, keyboard page navigation, page announcements, continuous reading, and reduced-motion support.

The NASA video and poster require a network connection. Streaming the video contacts NASA; no viewing behavior is sent back by this app.

## Project layout

- `index.html` — application shell and dialogs.
- `styles.css` — responsive feed, lesson, motion, and accessibility styles.
- `app.js` — rendering, interaction, local event capture, and persistence.
- `presentation.js` — pure, tested helpers for question/reveal, number hooks, and related-lesson rabbit holes.
- `lessons.js` — six demo lessons with per-lesson source and rights metadata.
- `recommender.js` — pure, tested content-based ranking and profile updates.
- `catalog-schema.js` — browser-safe lesson schema validator shared by client and server.
- `catalog-client.js` — progressive, validated catalog shard client with index refresh.
- `src/catalog/` — merge helper, catalog builder, local repository, and Vercel Blob repository.
- `src/ingestion/` — HTTP cache/retry helpers and cursor-based Wikipedia/Stats NZ adapters.
- `src/state/` — memory, file, Vercel Blob, and optional Upstash ingestion state stores.
- `src/replenishment/` — refill request validation/deduplication and locked worker runner.
- `api/` — Vercel Node Functions: `/api/replenish`, queue consumer `ingest-worker.js`, and catalog index proxy.
- `scripts/` — ingestion entry points.
- `vercel.json` — Vercel rewrite, Function limits, bundled content files, and Queue trigger.
- `sw.js` — offline shell cache.
- `tests/recommender.test.js` — recommendation behavior tests.
- `docs/initial-sources.md` — curated global and New Zealand source pack, rights lanes, guardrails, and starter items.
- `docs/vercel-plan.md` — Vercel Hobby deployment and consumption-triggered replenishment plan, with Netlify fallback notes.
- `content/initial-sources.json` — machine-readable source allowlist for the future ingestion pipeline (not yet loaded by the app).

## Important limitations

- The recommendation weights are product hypotheses, not validated learning-science constants.
- Immediate quizzes do not prove durable learning. A real version needs delayed recall, prerequisite metadata, and evaluation against an editorial baseline.
- The current six-item corpus is illustrative. Production content needs versioned sources, per-asset rights review, fact review, captions/transcripts, and correction history.
- The sample video is streamed from NASA and is not bundled for offline use. Some demo animations are original visual explanations, not imported media.
- Browser storage can be cleared and is not synchronized or encrypted by the app.
- Nested swipe behavior needs testing on physical iOS and Android devices, not only desktop mobile emulation.

## Licensing

The prototype code is **AGPL-3.0-or-later**; see `LICENSE`. Lessons and media retain their individual source rights; see the attribution attached to every lesson and `lessons.js`. Do not assume the software license relicenses third-party content.

The name **OpenDeepstash** is a working project directory name. A distinct public name and trademark check are recommended before a public launch.
