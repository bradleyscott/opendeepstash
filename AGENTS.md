# Project guidance

## Product direction

This is a personal-first, open-source learning feed. Optimize for delayed learning, transfer, user control, and portability—not watch time, clicks, streaks, or session length.

The agreed starting scope is a mobile web/PWA for general lifelong learners, curated existing content, no required account or subscription, and local-only personalization. Read `docs/research.md` and `docs/decisions.md` before changing the recommendation or content architecture.

Confirmed architecture: static-renderable PWA with **consumption-triggered replenishment**: the PWA signals a profile-free low-water mark to a minimal content service, which discovers/builds new allowlisted lessons before the unseen buffer empties. Periodic jobs are optional prewarming, not the primary trigger. Include a separate opt-in noncommercial source lane, a pure infinite vertical stream of finite lessons, source exercises plus self-recall, text/data first with official embeds, strict fail-closed quality gates with safe auto-update, and offline text/saved lessons. No accounts, social features, always-on behavioral backend, or routine per-lesson editorial workflow. Strict static hosting cannot provide dynamic replenishment without a small compute endpoint.

Deployment target: **Vercel Hobby primary** (personal/non-commercial only while free), with **Netlify Free** as fallback. Keep the `/api/replenish` and catalog contracts provider-neutral. Vercel services: Node.js Function, Queues, public Blob catalog shards plus Blob state objects (locks/cursors via conditional writes for single-user Hobby), and optional Schedules prewarm. Upstash Redis is an optional state adapter for higher concurrency. See `docs/vercel-plan.md`. Do not put learner profiles, events, or recommendation data on the server.

Current deployment: Vercel project `opendeepstash`, production URL <https://opendeepstash.vercel.app>, source <https://github.com/bradleyscott/opendeepstash>. The Vercel GitHub integration is not yet installed, so pushing to `main` does not automatically redeploy; use Vercel MCP/API or UI until it is connected.
## Implementation

- Keep the prototype dependency-free unless device testing or a concrete content/workflow need justifies a library.
- Keep generated-artifact ignore patterns root-anchored in both `.gitignore` and `.vercelignore` (for example `/catalog/`). A bare `catalog/` pattern also excludes source code under `src/catalog/` from Vercel web and Function bundles.
- Run `npm test` after changing `recommender.js`; ranking logic should remain pure and testable.
- Run the app with `npm run dev`; there is no build step.
- Keep vertical discovery separate from finite horizontal lessons. Never autoplay an unrelated lesson after a retrieval prompt.
- Keep automatically generated source lessons digestible: at most four short key-idea cards, each with a section heading, one lead sentence, and at most one short supporting sentence; full source text belongs behind the source link or continuous-reading view.
- Generated recall must stay deterministic and source-grounded: mix fill-in-the-gap prompts with source-matching multiple-choice checks cut from unchanged lesson headings or sentences; never use open-ended "explain it in your own words" prompts or AI-written questions.
- Label generated idea cards from their source structure (for example, `Overview` and `Idea 2 of 4`), not with generic onboarding copy such as "Start here".
- Swipe must always have visible button and keyboard alternatives. Preserve continuous reading, reduced motion, reflow, captions/transcripts, and inactive-panel accessibility.
- Do not send behavioral events to a server by default. Profile inspect/reset/export and data portability are core features.

## Content and licensing

- Application code is AGPL-3.0-or-later. Third-party lessons and assets retain their own rights.
- Keep content variety across main-lane adapters: in addition to Wikipedia, ingest allowlisted HTML sources (NASA Space Place, USGS Water Science School, NOAA Ocean Service, NASA SVS, DOC, NIWA, LINZ, GeoNet, MfE, Education Counts) through narrow host/path allowlists, source-specific content regions, and fail-closed extraction. Never scrape arbitrary links or republish third-party media.
- Never publish a raw table dump or generic multi-column data grid as a feed lesson. Data sources such as Stats NZ or OWID need a curated, single-question data story first: a few values, a designed comparison/trend visual, and context from the source. Keep the automated data adapters disabled until that format exists.
- Noncommercial and embed sources are explicit opt-in lanes controlled by `SOURCE_LANES` (default `main`). Only enable `noncommercial` (Te Ara, NZHistory, OpenStax, MIT OCW) or `embed` (PhET, trusted YouTube, Te Papa metadata) deliberately; never mix NC material into a default main corpus.
- Embed sources may use only official allowlisted embeds (PhET iframe, YouTube official player, or Te Papa metadata links). Never download, clip, rehost, transcribe, or offline-cache embedded media.
- The OWID grapher CSV/metadata adapter remains as a future reference implementation only; do not re-enable it for automatic replenishment until a curated single-question data-story format with a designed visual exists and origin licenses are checked. Project Gutenberg text must remove Project Gutenberg boilerplate/trademarks and preserve public-domain attribution.
- Run multiple source adapters in one replenishment job through the buffered catalog repository so later adapters never overwrite lessons published earlier in the same job.
- Every source and asset needs an exact canonical URL, creator, license/version, transformations, and review status. Do not treat public availability, an API, or an embed as permission to rehost or adapt.
- Wikipedia lead and section images are optional extras: attach an image to a card only when Wikimedia Commons metadata gives a reusable license (CC0, public domain, CC BY, or CC BY-SA), a named creator, and a license link (the Commons file page for public-domain works without a license deed). Show each image remotely with its credit, license link, and Commons file page; fail closed on NC, ND, non-free, or missing metadata.
- Keep public-domain/CC0/CC BY/CC BY-SA material in the main corpus. Isolate NC material and never mix incompatible SA/NC obligations into one derivative.
- Do not scrape Deepstash, TikTok, commercial book summaries, or ordinary YouTube videos.
- The personal MVP uses source-level trust and automated publication from narrow trusted-source allowlists; per-lesson human editorial review is not a product requirement.
- Prefer deterministic/extractive transformations and source-provided assessments. Do not use generative AI to rewrite factual claims or create unverified quizzes for automatic publication.
- Every automatically published lesson must display its source, revision, transformations, and "automatically adapted; not independently reviewed" status. Provide report/hide/source-disable controls and fail closed when rights or source quality signals are unclear.
- Apply the shared `content-policy.js` gate to both ingestion and the PWA catalog client: the default feed is general-audience only and filters out lessons targeted at children or young students (NASA Space Place, USGS Water Science School, craft/activity pages) and mature topics (sexual content, explicit violence/self-harm, weapons instructions). Keep content with ordinary historical or scientific mentions in the general feed.
- Keep source audience metadata (`provenance.audience`) and the derived content-policy fields consistent across adapters; do not remove the client-side filter, because it also hides older catalog lessons generated before the policy existed.

## Naming

`OpenDeepstash` is a working directory name, not a cleared public brand. Use a distinct name before launch.
