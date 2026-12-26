# OpenDeepstash prototype

A dependency-free, mobile-first PWA exploring a simple idea: **what if a short-form feed optimized for learning rather than watch time?**

This is a working interaction prototype, not a production learning platform. It was created alongside the product and technical research in [`docs/research.md`](docs/research.md), the confirmed choices in [`docs/decisions.md`](docs/decisions.md), the automated-source allowlist in [`docs/initial-sources.md`](docs/initial-sources.md), and the deployment plan in [`docs/vercel-plan.md`](docs/vercel-plan.md).

## Run

Requires a current Node.js version. There are no packages to install and no build step.

```sh
npm run dev
```

Open <http://localhost:4173>. Use a mobile viewport or a phone-sized browser window for the intended experience.

```sh
npm test
```

## Ingest trusted content

Generated catalog files are written to `catalog/` and intentionally ignored by Git. The browser falls back to the bundled demo lessons when no generated catalog exists.

```sh
# Fetch and validate the configured Wikipedia seeds
npm run ingest:wikipedia

# Build all available sources (Stats NZ is skipped if its key is absent)
npm run ingest

# Optional live Stats NZ ingestion: set the key in your environment first
STATS_NZ_API_KEY=... npm run ingest:stats-nz
```

Create a Stats NZ subscription key at <https://portal.apis.stats.govt.nz/how-to-subscribe>. Keys are read only from `STATS_NZ_API_KEY`, never written into catalog files or browser code. See `.env.example` for the expected variable name. The configured Stats NZ query comes from the official Aotearoa Data Explorer API guide and can be replaced with filtered Developer API URLs in `content/stats-nz-series.json`.

## What works

- Vertical, snap-based lesson feed with nested horizontal lesson pages.
- Short video, CSS/SVG motion lessons, paginated explanations, quizzes, and an interactive compound-growth model.
- Local personalization from topic choices, saves, “more/less,” completion, bounded dwell time, skips, quiz/recall results, and self-rated recall confidence.
- Progressive generated-catalog loading in ranked batches when the learner gets close to the end; validated source lessons fall back to bundled demos when no catalog exists.
- Data-table pages and source-excerpt self-recall with Again / Almost / Got it.
- Topic diversity penalties and an adjustable exploration setting.
- “Why this?” explanations, an inspectable learning profile, saved lessons, and full local reset.
- Browser local storage only: no account, analytics, backend, or remote behavioral events.
- Installable app manifest, offline application shell, visible Previous/Next controls, keyboard page navigation, page announcements, continuous reading, and reduced-motion support.

The NASA video and poster require a network connection. Streaming the video contacts NASA; no viewing behavior is sent back by this app.

## Project layout

- `index.html` — application shell and dialogs.
- `styles.css` — responsive feed, lesson, motion, and accessibility styles.
- `app.js` — rendering, interaction, local event capture, and persistence.
- `lessons.js` — six demo lessons with per-lesson source and rights metadata.
- `recommender.js` — pure, tested content-based ranking and profile updates.
- `catalog-client.js` — progressive, validated catalog shard client.
- `src/catalog/` — lesson schema and atomic static-catalog writer.
- `src/ingestion/` — HTTP cache/retry helpers and Wikipedia/Stats NZ adapters.
- `scripts/` — ingestion entry points.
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
