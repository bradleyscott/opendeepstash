# Product and architecture decision record

**Confirmed:** 26 December 2026  
**Status:** sufficient to begin the personal MVP; no further strategic product decisions are blocking implementation.

## 1. Confirmed product constraints

- Personal-first, but published as open source for others to try.
- General lifelong learners.
- Mobile web/PWA first.
- No required subscription or account.
- Curated existing content rather than a creator platform.
- Vertical discovery feed with short video, animation, interactive diagrams, and horizontal paginated text.
- Local-only personalization and learning history.
- Trusted-source allowlists and automated publication; no routine per-lesson human editorial review.
- Deterministic/extractive transformation, not generative AI rewriting of factual claims or unverified AI-authored quizzes.
- Global and New Zealand sources.
- Application code: AGPL-3.0-or-later. Third-party content retains its individual rights.

## 2. Remaining strategic decisions — resolved

| Decision | Confirmed choice | Architectural consequence |
|---|---|---|
| Commercial/licensing direction | **Noncommercial + separate NZ NC lane** | Main lane remains public-domain/CC0/CC BY/compatible BY-SA. Te Ara, NZHistory, OpenStax, MIT OCW, and similar content stays in a separate noncommercial lane. Never mix incompatible license obligations into one derivative. |
| Ingestion and hosting | **Consumption-triggered replenishment + optional prewarm** | The PWA watches its unseen lesson buffer. Near a low-water mark it requests another batch from a minimal, profile-free content service. Before serving, the service checks the ready reservoir and enqueues new source discovery/building when it falls below target. A scheduled prewarm is optional, not the primary trigger. Strict static hosting without any compute cannot trigger dynamic replenishment. Learner events and ranking remain local; there is no behavioral backend. |
| Feed/session structure | **Pure infinite feed** | The vertical stream continues indefinitely. Individual lessons remain finite. Review/recall cards may appear in the stream, but there are no forced session goals, daily editions, or required stopping points. |
| Learning evidence | **Source exercises + self-recall** | Use source-provided objective exercises when available. Otherwise use free recall, cloze prompts, and Again/Almost/Got it. Self-report is confidence/review evidence, not objective mastery. |
| Media ambition | **Text/data first + official embeds** | Deterministic pages and charts are the baseline. Use NASA media, PhET, and trusted video only through permitted delivery methods. No YouTube downloading/rehosting or indiscriminate media caching. |
| Public product boundary | **Single-user local profile, no accounts** | No social feed, comments, public creator system, shared behavior, or multiuser backend. Each installation is personal. |
| Quality and updates | **Strict gates + safe auto-update** | Fail closed on unclear rights, source quality, or structure. Pin source revisions, but replace a lesson when the new revision passes the same checks. Keep provenance/history and source-level kill switches. |
| Offline behavior | **Offline text and saved lessons** | Cache the app shell, catalog metadata, text lessons, saved items, and progress. Third-party media stays online unless its specific license permits downloading and offline use. |
| Deployment target | **Vercel primary; Netlify Free fallback** | Vercel Hobby is the primary personal/noncommercial target: Node Function for the low-buffer endpoint, Queues for replenishment, public Blob for catalog shards and single-user state objects (atomic conditional writes for locks/cursors), and optional Schedules for prewarm. An Upstash Redis state adapter is optional for higher concurrency. Keep the endpoint/catalog contract provider-neutral so Netlify Functions + Blobs can serve as fallback. Do not put learner profiles or events on the server. |

## 3. Resulting system

```text
PWA tracks the local unseen buffer
  → at the low-water mark, requests the next unseen batch from the content service
  → content service checks the ready reservoir (no learner profile or events sent)
  → if below target, enqueues source discovery and replenishment
  → allowlisted source adapters fetch new candidates
  → rights/quality/deduplication gates fail closed or accept
  → deterministic lesson transformation
  → versioned catalog shards are published
  → PWA receives unseen batches and ranks them locally
  → infinite vertical stream; profile, recall history, saves, and offline cache stay local
```

This is the dynamic replenishment loop. A small content-control service (a local Node process for personal use or one serverless/edge function for public hosting) is required to turn a low-buffer signal into new source ingestion. A purely static deployment can only prebuild a finite catalog with an external scheduler; it cannot react to consumption.

The pure infinite feed is a supply and presentation decision, not an instruction to autoplay unrelated media in the middle of a retrieval exercise. Video/audio remains user-controlled, and a lesson must end before the next vertical discovery item begins.

## 4. Implementation defaults that do not need more product discussion

- **Adapter order:** Wikipedia first for revision/share-alike handling; Stats NZ second for API keys, data cards, and adapted-data attribution; then NASA, USGS, DOC, NIWA, MfE, GeoNet, LINZ, and other allowlisted sources.
- **Catalog scale:** replenish from actual consumption. Start with a per-install low-water mark (for example 8 unseen eligible lessons) and a target reservoir (for example 40 lessons), refreshed by the content service before the learner reaches the end. A periodic job may prewarm or repair the reservoir, but it is not the primary mechanism. A fixed seed list that only rebuilds the same lessons is not replenishment; discovery must advance.
- **Repository packaging:** keep source adapters, policies, and attribution manifests in the open-source repo. Do not assume third-party lesson caches belong in the repo. NC content is an explicit opt-in build/source lane, not silently bundled into the default distributable corpus.
- **Secrets:** API keys exist only in the content service/worker environment, never in browser code or public catalog shards. Low-buffer signals carry no learner profile or behavioral history.
- **Ranking:** interpretable local rules; proposed starting slate 70% new learning, 20% due review, 10% exploration. Weights and ratios are hypotheses to evaluate, not established constants.
- **Review schedule:** start with simple expanding intervals such as 1, 3, 7, and 16 days, adjusted using self-recall outcomes. Do not claim these intervals are scientifically universal.
- **Taxonomy:** begin with source, topic, region, format, expected duration, and basic difficulty. Add concept prerequisites and a richer knowledge graph only when real content requires them.
- **Language:** English UI first. Preserve original te reo Māori text, macrons, names, and attribution; do not auto-translate cultural or historical material.
- **Metrics:** local-only by default. Measure recall confidence, review completion, source click-through, saves, and self-reported usefulness rather than maximizing watch time or session length.
- **Operations:** source/item hide and disable controls, report links, visible automatic-adaptation labels, correction history, and source-level kill switches replace the editorial queue.
- **Brand:** choose a distinct public name and check trademarks before launch; OpenDeepstash remains a working directory name.

## 5. Deliberately deferred

- Accounts, encrypted sync, social features, comments, creator uploads, and collaborative filtering.
- AI-written factual summaries or quizzes.
- Full offline third-party media.
- Native iOS/Android shells.
- A general-purpose H5P/LMS authoring platform.
- Live multiuser recommendation infrastructure.
- Notifications, donations, grants, or other sustainability work beyond keeping static operating costs low.

## 6. Reference documents

- `docs/research.md` — competitor, learning-science, recommendation, rights, and architecture research.
- `docs/initial-sources.md` — source lanes, guardrails, and concrete starter items.
- `content/initial-sources.json` — machine-readable starter source allowlist.
- `AGENTS.md` — binding implementation guidance for future work.
