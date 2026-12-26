# Open learning feed: product and technical research

**Research date:** 26 December 2026  
**Scope:** an open-source, no-subscription mobile web/PWA for general lifelong learners; initially personal and self-hosted; curated existing content; vertical discovery with short video, meaningful animation, interactive diagrams, and horizontal paginated explanations.

> **Product decision update:** the personal MVP will not require per-lesson human editorial review. It will use narrow trusted-source allowlists, automated rights/quality gates, deterministic transformations, source-provided assessments where available, and visible provenance. Automatically published lessons must be described as automatically adapted, not independently reviewed. This supersedes the human-review requirements elsewhere in this document; the research on rights, learning quality, and source risks still applies.

## 1. Executive conclusion

The idea is viable, but **“Deepstash + TikTok for education” is not a unique product**. Deepstash already has idea cards; Learna, edgi, Loorio, spirkz, and TidBit have educational feeds; Curiate has finite source-linked discovery; Imprint and Nibble have polished visual microlessons; Headway, Kinnu, Loorio, and the open-source Stash app already include forms of retrieval or spaced review.

The strongest unoccupied combination found in this review is:

> **An open, installable curiosity feed that turns rights-cleared explanations into finite, source-linked learning paths, with local progress and recommendations based on mastery that the learner can understand and control.**

The product should be built around two loops, not one infinite feed:

1. **Discovery loop:** vertical feed → interesting lesson → explicit topic/format feedback.
2. **Learning loop:** objective → segmented explanation → prediction or retrieval → explanatory feedback → application → delayed review.

The hard problems are content rights, editorial quality, assessment design, and sustainable production. The feed UI is comparatively easy. A sophisticated recommender is not an early requirement.

### Recommended initial decisions

- Start as a **local-first PWA**, with no account and no behavioral server.
- Start with **text, original diagrams, and carefully selected media**, not a costly original-video catalog.
- Use only **public-domain, CC0, CC BY, and CC BY-SA** material in the main adaptation pipeline. Isolate noncommercial material if added later.
- Give every lesson one assessable objective and one retrieval activity. Add delayed review before adding machine learning.
- Use an interpretable heuristic ranker. Do not optimize raw watch time, clicks, streaks, or session length.
- Keep content and progress portable through versioned JSON/Markdown manifests and complete export.
- Position the project as **open learning infrastructure with an excellent feed**, not as the first educational feed.

---

## 2. Competitive landscape

Product capabilities and prices below are snapshots from official pages, app-store listings, terms, and repositories. Prices are regional and promotion-dependent. “Closed” means no official full-product open-source release was identified; it does not mean the vendor has released no open-source components.

### 2.1 Closest products

| Product | What already exists | Business/open status | Main lesson for this project |
|---|---|---|---|
| [Deepstash](https://deepstash.com/) | Short idea cards, topic feeds, audio, collections, user-created ideas, read/save personalization | Free limited tier with ads; Pro; closed | Excellent low-friction cards and collections. Do not assume summaries are automatically rights-cleared or that memorable cards establish learning. Its [terms](https://deepstash.com/terms-of-service) disclose editorial retellings and AI-assisted curation. |
| [Learna](https://learna.app/) | Short-lesson feed, ordered paths, quizzes, saves, AI tutor; curated educational YouTube videos through the player | Free feed/quizzes in public beta; closed | Closest match to curated video + feed + curriculum. Its [terms](https://learna.app/terms) credit creators and distinguish Learna’s lesson layer from third-party video. Embedding does not permit clipping, rehosting, or offline copies. |
| [Curiate](https://curiate.app/) | Source-linked microlessons, Quick Checks, saves, knowledge map, visible recommendation searches, finite discovery pages | Free public library; optional Premium; closed | Strong model for finite sessions, deliberate source reading, and steerable discovery. Source links and finite feeds are not unique by themselves. |
| [edgi](https://edgi.tv/) | Vertical educational creator videos, generated short lessons, collectible knowledge cards/map, optional social-app blocker | Free core; optional Pro; closed | A durable card/map gives each session an artifact. Generated lessons still require provenance and review. See [terms](https://edgi.tv/terms-of-use) and [creator information](https://edgi.tv/creators). |
| [Loorio](https://www.loorio.com/) | Short educational video, creator following, quizzes, spaced review, social study mechanics, tutoring | Free video feed; paid additions permitted; closed | Quiz outcomes influence later review, which is more learning-relevant than watch-based recurrence. Avoid launching creator social, AI tutoring, courses, and moderation all at once. |
| [Stash](https://github.com/safwanpp/stash) | MIT-licensed offline Android app with vertical cards, quizzes, streaks, spaced repetition, local export | Open source; no login, backend, tracking, or subscription | A direct open-source Deepstash-style product already exists. Reuse architectural ideas only after separately auditing its book-derived content rights; an MIT code license does not clear the content. |
| [WikiTok](https://github.com/IsaacGemal/wikitok) | MIT-licensed vertical feed of Wikipedia previews | Open source | Useful minimal reference and evidence that random discovery can be compelling. It lacks curriculum, mastery, media lessons, and meaningful personalization. |
| [Nibble](https://nibble-app.com/) | Short general-knowledge lessons with visuals, quizzes, animation, audio, and games | Subscription catalog; closed | One idea can work across formats, but variety must remain subordinate to a coherent objective. |
| [Imprint](https://imprintapp.com/) | Highly produced animated visual stories, short chapters, quizzes, saved insights | Subscription; closed | Benchmark for explanatory visual design—and a warning about illustration/animation production cost. |
| [Kinnu](https://www.kinnu.xyz/kinnuverse) | Short pathways, cumulative questions, retention-oriented learning engine | General Knowledge free/ad-free with optional IAP; closed | Connect lessons into schemas and cumulative retrieval rather than treating each card as an isolated completion. |
| [Headway](https://makeheadway.com/) | Book summaries, personalized Shorts, challenges, recaps, spaced repetition | Subscription; closed | Goal plans and review are a useful bundle. Avoid opaque pricing and engagement-heavy mechanics. |
| [Blinkist](https://www.blinkist.com/) | Book/podcast summaries and daily recommendations | Subscription; closed | Its [publisher partnership explanation](https://support.blinkist.com/en/articles/10033219-what-about-copyrights-are-you-stealing-from-authors) illustrates a much stronger rights strategy than unlicensed bulk summarization. |
| [Brilliant](https://brilliant.org/) | Interactive STEM problems, diagnostics, guided paths, adaptive plans | Subscription; closed | The benchmark for useful interactivity. A diagram should let the learner test a mental model, not merely decorate text. |
| [Khan Academy](https://www.khanacademy.org/) | Free video/articles/exercises, mastery tracking, recommended next lessons | Nonprofit free core; optional paid AI tutor; closed platform | Mastery comes from performance on practice, not views. Its [mastery documentation](https://support.khanacademy.org/hc/en-us/articles/115002552631-What-are-Course-and-Unit-Mastery) is a useful reference. |

Other direct products worth monitoring include [spirkz](https://www.spirkz.com/), [TidBit](https://apps.apple.com/us/app/tidbit-short-form-learning/id6747410369), [NerdSip](https://nerdsip.com/), and [iCommit](https://icommit.app/). TikTok itself has a [STEM feed](https://support.tiktok.com/en/using-tiktok/exploring-videos/stem-feed) with content review processes, but its recommendation objective and creator ecosystem are not aligned with this project’s learning-first/local-first goals.

### 2.2 Open learning platforms

- [Oppia](https://github.com/oppia/oppia) is a strong reference for branching explanations and targeted feedback, not a lightweight feed foundation.
- [H5P](https://h5p.org/) provides portable interactive HTML5 lesson formats. Individual code libraries and content items have their own licenses.
- [Kolibri](https://github.com/learningequality/kolibri) is an excellent offline content-packaging and distribution model, but is school/server-oriented.
- [Anki](https://github.com/ankitects/anki) and its [algorithm documentation](https://docs.ankiweb.net/faqs/what-spaced-repetition-algorithm) are useful references for learner-owned review history and scheduling.
- [Moodle](https://github.com/moodle/moodle) and [Open edX](https://github.com/openedx/openedx-platform) solve institutional LMS problems. Adopting either to build a personal vertical feed would add far more course administration and operational complexity than product value.

### 2.3 Shutdowns and continuity risk

These examples do not prove that short-form learning fails. They show why portability matters:

- [Artifact’s shutdown letter](https://medium.com/artifact-news/shutting-down-artifact-1e70de46d419): a loved personalization product can still be an insufficient standalone business.
- [Mozilla’s Pocket shutdown notice](https://support.mozilla.org/en-US/kb/future-of-pocket): even a large organization can remove a save/discovery service and its API.
- [Listenable’s farewell](https://listenable.io/): a proprietary catalog can disappear; the notice gives no failure cause, so none should be invented.
- [Mindstone’s FAQ](https://mindstone.com/company/faq): general learning products can pivot to narrower professional markets.
- [BeFreed’s service notice](https://befreed.ai/service-update): exports are less useful when central media are omitted.

**Implication:** offline usability, source links, open content manifests, self-hosting, and complete export are practical product features, not ideological extras.

### 2.4 Competitive position

Avoid these claims:

- “No one else does vertical educational learning.”
- “The first open-source Deepstash.”
- “The first ethical or finite learning feed.”
- “A quiz after a video makes this a learning system.”

A defensible promise is:

> **No account, no subscription, no hidden behavioral profile: an open learning feed with source-level rights, finite lessons, delayed review, and progress you can export.**

---

## 3. Learning science translated into product rules

### 3.1 What has strong support

| Finding | Concrete product rule | Evidence |
|---|---|---|
| Immediate performance is not durable learning | Never infer mastery from a completed view or one quiz answer. Measure delayed retention and transfer. | [Soderstrom & Bjork, 2015](https://doi.org/10.1177/1745691615569000) |
| Retrieval practice improves classroom achievement | Require an answer or prediction before revealing the explanation. Use distractors based on real misconceptions and follow with explanatory feedback. | [Yang et al., 2021, 222 classroom studies](https://doi.org/10.1037/bul0000309) |
| Retrieval can support transfer, with moderators | Include novel application questions, not only verbatim facts or copied quiz wording. | [Pan & Rickard, 2018](https://doi.org/10.1037/bul0000151) |
| Distributed practice supports retention | Maintain a visible review queue. Ask the question first; do not simply replay the lesson. Adapt intervals using outcomes and review burden. | [Cepeda et al., 2006](https://doi.org/10.1037/0033-2909.132.3.354), [2008](https://doi.org/10.1111/j.1467-9280.2008.02209.x) |
| Meaningful segmentation helps | Break at conceptual or causal boundaries, not at an arbitrary number of seconds. Show “Mechanism, 2 of 4”; provide Back and Continue. | [Rey et al., 2019, 56 studies](https://doi.org/10.1007/s10648-018-9456-4) |
| Irrelevant engaging material can hurt learning | Use a relevant misconception, question, or surprising consequence as the hook. Remove decorative motion, unrelated anecdotes, and nonessential music. | [Sundararajan & Adesope, 2020](https://doi.org/10.1007/s10648-020-09522-4) |
| Signaling can guide attention | Briefly highlight the relevant diagram component; use consistent color plus text/shape; remove the cue afterward. | [Richter, Scheiter & Eitel, 2016](https://doi.org/10.1016/j.edurev.2015.12.003) |
| Worked examples help novices | Show goal → steps → rationale, then fade to completion and independent problems. | [Barbieri et al., 2023](https://doi.org/10.1007/s10648-023-09745-1) |
| Feedback has heterogeneous effects | Require an attempt, explain the misconception, and suggest the next action. Do not substitute praise or streaks for information. | [Wisniewski et al., 2020](https://doi.org/10.3389/fpsyg.2019.03087) |

### 3.2 What is conditional

**Video and animation.** Video can help when it is well designed and integrated, but the medium is not the active ingredient ([Noetel et al., 2021](https://doi.org/10.3102/0034654321990713)). Animation has positive average effects compared with static graphics, but results vary ([Berney & Bétrancourt, 2016](https://doi.org/10.1016/j.compedu.2016.06.005)). Use animation for change, process, and causality; use static diagrams when learners need time to inspect stable relationships.

**Interactivity.** Unguided discovery is generally inferior to guided discovery ([Alfieri et al., 2011](https://doi.org/10.1037/a0021017)). A good simulation sequence is:

1. Orient the learner to the model.
2. Ask for a prediction.
3. Manipulate one meaningful variable.
4. Make the result visible.
5. Ask the learner to explain the discrepancy.
6. Debrief the principle.
7. Test a new scenario.

**Interleaving.** Mixing related problem types can improve discrimination, but effects depend on the material ([Brunmair & Richter, 2019](https://doi.org/10.1037/bul0000209)). Randomly jumping from astronomy to cooking is not the same instructional technique as interleaving related problem types.

**Multimedia redundancy.** “Say it, show it, and write it” is not a universal rule. Competing narration, dense text, animation, captions, comments, and controls can overload working memory. Remove competing decoration while retaining accurate captions and accessible alternatives. See [Mayer & Moreno](https://doi.org/10.1207/S15326985EP3801_6) and [Sweller, van Merriënboer & Paas](https://doi.org/10.1007/s10648-019-09465-5).

### 3.3 Short-form limitations

There is not enough direct evidence to claim that short educational video inherently damages attention or is superior for learning. One narrow 2025 experiment found lower immediate quiz performance for two short videos than their transcript for low-complexity material; it does not justify a universal conclusion ([Otto, 2025](https://doi.org/10.1016/j.compedu.2025.105330)).

Design responses that do not depend on speculative claims:

- Do not autoplay the next unrelated lesson after a retrieval question.
- End on a stable summary or a **Continue / Review / Stop** choice.
- Keep **Discover** separate from **My learning plan**, so ranking cannot rearrange prerequisites.
- Provide a continuous-reading equivalent and source deep dive.
- Use the feed for discovery, motivation, and review; use paths for coherent progression.
- Track delayed learning, not additional items consumed.

There is no evidence-based universal ideal clip length. Conceptual completeness is a better rule than “every lesson must be 60 seconds.”

### 3.4 Pagination, motion, and accessibility

Horizontal pagination should support meaningful segments, not be justified as inherently better for comprehension. A 2025 smartphone experiment found no significant paging-versus-scrolling difference for its immediate narrative task ([Joshi et al.](https://doi.org/10.1145/3706599.3720178)).

Required interaction rules:

- Provide visible Previous/Next buttons; swipe cannot be the only navigation method under [WCAG pointer guidance](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html).
- Support keyboard navigation without globally hijacking arrows.
- Show page position and title; dots alone are insufficient.
- Do not auto-advance or impose reading timers.
- Remove inactive panels from keyboard navigation and the accessibility tree.
- Allow vertical scrolling within a panel when enlarged text requires it.
- Offer continuous reading and preserve reading position.
- Respect reduced motion and provide static/step-through equivalents for pedagogically essential motion.
- Provide accurate captions, transcripts, and meaningful visual alternatives. See the [WAI media guidance](https://www.w3.org/WAI/media/av/).

The prototype implements button/keyboard alternatives, page announcements, continuous reading, reduced-motion CSS, and source text. Production media still needs human-reviewed captions and transcripts.

---

## 4. Recommendation system

### 4.1 Optimize the right objective

A useful long-term objective is:

> **Expected durable learning gain per learner-active minute, subject to satisfaction, prerequisite, accessibility, diversity, and user-control constraints.**

Watch time, completion, saves, and likes are weak satisfaction/engagement proxies. They can help estimate preference, but cannot establish mastery. Delayed recall and transfer are the strongest practical learning signals.

### 4.2 Metadata required before ML

Each lesson needs:

```text
lesson_id, content_version
subject/topic IDs and concept IDs
one or more assessable learning objectives
prerequisite concept IDs
difficulty and expected active duration
format, language, captions/transcript availability
source, author, license/version, attribution, transformations
editorial and factual review status
assessment IDs mapped to concepts and difficulty
```

Distinguish:

- **Topic:** interest and diversity.
- **Concept:** mastery, prerequisites, and review.
- **Format:** preference and accessibility.
- **Quality:** editorial review, not popularity.

Local learner state should include declared goals, excluded topics/formats, concept mastery estimates, review due dates, exposure history, and explicit accessibility preferences. Events should be append-only and versioned, with foreground active time, unique coverage, quiz delay, ranking policy version, and score reasons.

### 4.3 Signal hierarchy

| Signal | Recommended weight/use | Caveat |
|---|---|---|
| Declared goals, “more/less,” exclusions | Strongest preference signals; exclusions can be hard constraints | Must remain editable and never be learned away |
| Delayed recall | Strongest learning signal | Missing delayed assessments are unknown, not failures |
| Immediate quiz | Useful current mastery update | Does not prove retention |
| Save | Medium usefulness/intention signal | Not evidence of mastery |
| Like | Weak satisfaction signal | Presentation and popularity bias |
| Completion | Weak consumption signal | Short/easy content completes more often |
| Normalized foreground dwell | Very weak preference feature | Confusion and idle time confound it; cap it |
| Early skip | Small negative preference signal | Can mean “already know this”; offer that alternative |
| Wrong answer | Update mastery/review | Must not be interpreted as disliking the topic |

Normalize dwell by expected active duration and clip it to `[0,1]`. Exclude background and idle time. The prototype demonstrates capped dwell; production should use foreground activity and unique media coverage.

### 4.4 Practical v1 slate

For ten positions:

- **7** appropriate next lessons.
- **2** due reviews, reallocated if none are due.
- **1** exploration item from an eligible underexposed topic/format.

This is a product heuristic, not a scientifically validated ratio. It makes exploration bounded and prevents the feed from becoming only repetition or only familiar topics.

A compact scoring model is:

```text
learning_value = quality * interest * (0.55 * knowledge_gap + 0.45 * difficulty_fit)
review_urgency = clip((target_recall - predicted_recall) / target_recall, 0, 1)

score = 0.55 * learning_value
      + 0.25 * review_urgency
      + 0.10 * satisfaction
      + 0.05 * format_preference
      - 0.10 * early_skip_propensity
      - 0.20 * session_fatigue
      - 0.15 * redundancy_within_batch
      + bounded_exploration_bonus
```

All numerical weights are starting hypotheses to evaluate, not established constants.

For review, a simple recall model is:

```text
predicted_recall = 2 ^ (-elapsed_time / current_half_life)
```

Start with fixed expanding intervals if preferred. Increase the interval after successful delayed recall and shorten it after failure. Do not deploy a complex forgetting model until there is enough longitudinal data to test calibration. [Settles & Meeder](https://aclanthology.org/P16-1174/) provide a half-life regression reference; [TrueLearn](https://arxiv.org/abs/1911.09471) is a useful later educational-modeling baseline.

### 4.5 What not to build initially

Do not begin with matrix factorization, neural two-tower retrieval, transformer sequence models, deep knowledge tracing, end-to-end reinforcement learning, a vector database, or a GPU service. One user and a small catalog have no collaborative structure or data volume to justify them.

Later, with consented multi-user data and mature outcomes, compare the heuristic with item-item neighbors, implicit ALS/BPR, or hybrid [LightFM](https://arxiv.org/abs/1507.08439). Collaborative output should remain one feature alongside local mastery, prerequisites, review, exclusions, and diversity.

Useful later tools include [py-fsrs](https://github.com/open-spaced-repetition/py-fsrs), [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs), [TrueLearn](https://github.com/TrueLearnAI/truelearn), [LightFM](https://github.com/lyst/lightfm), and [Vowpal Wabbit contextual bandits](https://vowpalwabbit.org/tutorials/contextual_bandits.html). They are options for evaluation, not MVP dependencies.

### 4.6 Evaluation

Primary outcomes:

- Delayed unaided recall after 1, 7, and ideally 30 days.
- Performance on novel transfer questions.
- Learning gain per active hour, reported alongside absolute gain.
- Calibration of predicted mastery/recall against observed outcomes.

Guardrails:

- Topic diversity and declared-goal coverage.
- Repeat exposure excluding due review.
- Explicit too-easy, too-hard, and not-interested rates.
- Self-reported usefulness and control.
- Unplanned session extension and usage growth with flat/declining learning.

Compare against a stable editorial/prerequisite baseline. For one user, use exploration slots and comparable session/slate randomization where educationally safe. Do not generalize broad efficacy claims from an N=1 project. Standard click/recommendation metrics cannot establish learning benefit.

---

## 5. Content strategy and rights

This is general product research, not jurisdiction-specific legal advice.

### 5.1 Use two separate rights lanes

**Main durable corpus:** public domain, CC0, CC BY, CC BY-SA. Suitable for adaptation and public redistribution when each license is followed.

**Optional noncommercial collection:** CC BY-NC and CC BY-NC-SA. Keep it separate from commercial builds, advertising, and incompatible share-alike adaptations.

For the simplest public project, use only the main lane initially. Do not describe the whole repository as one content license. “Open-source code” and “openly licensed lessons” are separate decisions.

### 5.2 Source assessment

| Source | Practical use | Conditions |
|---|---|---|
| [Wikipedia/Wikimedia](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use#7._Licensing_of_Content) | Strong initial source for adaptable explanations | Wikipedia text is generally CC BY-SA 4.0. Attribute contributors, link a permanent revision and license, identify changes, and share adaptations alike. Images/media have separate licenses; check each Commons file. |
| [NASA](https://www.nasa.gov/nasa-brand-center/images-and-media) and [SVS](https://svs.gsfc.nasa.gov/help) | Science video, animations, data, and original diagrams | NASA-created media are generally US public domain, with branding, endorsement, third-party, and personage caveats. Some SVS audio is separately licensed; remove or clear it. |
| [USGS](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits) | Earth science, maps, data, and explanations | USGS-authored material is generally US public domain; check third-party illustrations and credits. |
| [Project Gutenberg](https://www.gutenberg.org/policy/permission.html) | Public-domain primary texts | Check every ebook header and US status. Follow trademark/license instructions when adapting; avoid modern introductions, translations, covers, and annotations unless separately cleared. |
| [OpenStax](https://openstax.org/blog/openstax-licensing) | Selected pinned older editions marked CC BY | New/updated titles generally moved to CC BY-NC-SA in April 2026. Record the exact book/version and preserve required notices. Older CC BY grants are not retroactively converted. |
| [OER Commons](https://help.oercommons.org/support/solutions/articles/42000120234-usage-rights) | Discovery of candidate resources | It is an aggregator, not a blanket license. Verify the original item; reject unclear/ND rights by default. |
| [MIT OpenCourseWare](https://ocw.mit.edu/pages/privacy-and-terms-of-use) | Optional noncommercial collection | Mostly CC BY-NC-SA 4.0 with source-specific notices. Do not merge with a commercially reusable BY-SA derivative. |
| [Khan Academy](https://support.khanacademy.org/hc/en-us/articles/202262954-Can-I-use-Khan-Academy-s-videos-name-materials-links-in-my-project) | Prefer links or official embeds | Noncommercial, attribution, branding, and version nuances. Verify the exact item before adapting. |
| [PhET](https://phet.colorado.edu/en/licensing) | Optional noncommercial STEM simulations | Current regular HTML simulation files are CC BY-NC 4.0; code and required attribution have separate considerations. |
| [CK-12](https://info.ck12.org/curriculum-materials-license) | Link only unless written permission is obtained | Current custom license is revocable and restricts aggregation and automated derivative creation. Do not use in the initial ingestion pipeline. |

### 5.3 Rules worth enforcing in software

Reject publication when:

- The source has no exact rights basis or license/version.
- An ND work is adapted, abridged, translated, or cropped.
- BY-SA and BY-NC-SA source material feed the same derivative lesson.
- A commercial build includes NC or education-only content.
- A rehosted asset lacks redistribution/adaptation permission.
- Required attribution or transformation notices are absent.
- Third-party images, music, or footage remain unresolved.
- Rights review or factual review is missing.

A feed can be a collection of separately licensed works. ShareAlike does not automatically relicense unrelated lessons or application code, but each incorporated work and adaptation retains its obligations.

### 5.4 Video and animation

Use official YouTube/Vimeo embeds for ordinary third-party videos. Embedding does not grant adaptation, rehosting, clipping, or offline-download rights. See [YouTube’s terms](https://www.youtube.com/t/terms) and [embedding guidance](https://support.google.com/youtube/answer/171780). TED-Ed’s [FAQ](https://help.ted.com/hc/en-us/articles/360005308974-General-TED-Ed-lessons-FAQ) is a useful specific example: standard embedding is not permission to edit and redistribute.

Rehost only when the exact asset and embedded third-party material are cleared. Prefer original SVG/JS diagrams based on facts and data. Keep code, visual assets, data, narration, music, and source text as separate rights records.

### 5.5 Content manifest

A lesson manifest should contain:

```yaml
id: earth-energy-balance
version: 1.0.0
title: Earth's Energy Balance
subjects: [earth-science]
concepts: [energy-balance, radiation]
objectives: [explain-how-input-and-output-affect-temperature]
prerequisites: [conservation-of-energy]
difficulty: introductory
expectedActiveSeconds: 360
status: reviewed
lessonLicense: CC-BY-SA-4.0
pages:
  - id: energy-inputs
    sourceRefs: [nasa-energy]
    attributionRefs: [nasa-energy]
assets:
  - id: energy-animation
    kind: animation
    delivery: original
    rightsRef: project-code-and-art
    altText: ...
sources:
  - id: nasa-energy
    title: Exact source title
    creators: [credited creator]
    canonicalUrl: https://...
    revisionOrRelease: ...
    retrievedAt: ...
    contentHash: sha256:...
    rightsBasis: PD-USGov
    licenseOrPolicyUrl: https://...
    transformations: [abridged, rearranged, captioned]
reviews:
  rights: approved
  factual: approved
```

Generate attribution from metadata. A Wikipedia-style credit should say:

> Adapted from “[Title]” by Wikipedia contributors, [permanent revision], licensed under [CC BY-SA 4.0]. Abridged and rearranged; original examples and quiz added. This adaptation is licensed CC BY-SA 4.0.

Rights clearance is not factual verification. Pin revisions, check central claims against authoritative or primary references, distinguish “derived from” from “fact-checked against,” review AI-assisted drafts manually, and maintain a public correction history.

### 5.6 Initial corpus recommendation

Start with 25–50 lessons across three or four durable clusters rather than thousands of generated facts:

1. **How we know things:** scientific method, correlation/causation, common reasoning errors, reading evidence.
2. **Earth and space:** plate tectonics, map projections, energy balance, scale of the solar system.
3. **Learning how to learn:** retrieval, spacing, interleaving, worked examples, attention.
4. **Everyday mental models:** compounding, opportunity cost, feedback loops, probability.

Each lesson should be approximately 5–7 meaningful pages: question → explanation → example → visual/interactive → retrieval → recap/sources. Avoid medical advice, financial advice, fast-moving news, and contested current events initially.

---

## 6. Technical architecture

### 6.1 Recommended phased architecture

**Phase A — current personal prototype**

- Dependency-free HTML, CSS, and JavaScript modules.
- Static JSON lesson manifests.
- Browser local storage for preferences and a bounded event history.
- Pure local ranking functions with unit tests.
- Native video, CSS/SVG animation, and original interactive diagrams.
- Service worker for the application shell, not indiscriminate third-party media caching.
- Static hosting; no required backend.

This is the simplest structure for evaluating the interaction and content model. It is already implemented in this repository.

**Phase B — hardened personal/self-hosted MVP**

Add only when the corresponding need appears:

- [Dexie.js](https://github.com/dexie/Dexie.js) for structured IndexedDB event, progress, and saved-content records. Its [documentation](https://dexie.org/) demonstrates versioned IndexedDB schemas; local storage becomes awkward once review and event history grow.
- [Swiper](https://github.com/nolimits4web/swiper) if native nested scroll-snap proves unreliable on physical devices. Its current documentation/source covers nested touch handling, keyboard controls, and virtual slides. Do not add it before device testing identifies a need.
- A typed component framework and Vite-based build only when the UI/component complexity justifies it.
- [Decap CMS](https://github.com/decaporg/decap-cms) or another Git-based editor if non-code authoring becomes important; the underlying content remains versioned JSON/Markdown.
- Optional [H5P through Lumi Education](https://github.com/Lumieducation/H5P-Nodejs-library) for reusable interactive content. Its [architecture documentation](https://github.com/Lumieducation/H5P-Nodejs-library/blob/master/docs/usage/architecture.md) makes clear that it requires application server/client integration; it is not a drop-in static-player solution. Audit the licenses of all distributed H5P components.

**Phase C — optional accounts/community**

- Small Node API and PostgreSQL only when accounts, shared authoring, or cross-device sync are real requirements.
- Object storage/CDN and an asynchronous FFmpeg worker only for media that may legally be rehosted.
- SQL scoring initially; semantic retrieval/pgvector and collaborative recommenders only after demonstrated value.
- Explicit opt-in for behavioral synchronization; end-to-end encryption where practical.

Do not start with Open edX, Moodle, a recommender microservice, a separate learning-record store, or a custom neural recommendation platform.

### 6.2 Feed implementation rules

- Keep the active lesson and immediate neighbors mounted/prefetched; release offscreen media.
- Pause video and animations when a lesson leaves view.
- Never autoplay the next unrelated lesson after a question.
- Prevent nested gestures from trapping vertical exit or browser Back.
- Preserve feed, lesson, and page position across backgrounding and rotation.
- Prefetch metadata before media; use posters and explicit playback on constrained connections.
- Cache explicit downloadable lessons with quotas/eviction. Do not cache embedded third-party video contrary to platform terms.
- Keep “why this?” score components alongside the recommendation for audit/debugging.

### 6.3 Privacy

Default architecture:

1. Fetch public catalog and media.
2. Store events, mastery, preferences, and review state locally.
3. Rank on-device.
4. Send no behavioral telemetry by default.
5. Offer inspect, edit, export, reset, and delete.
6. Make any later sync separately opt-in and purpose-specific.

“Local” is not automatically secure: browser/device access, backups, third-party media requests, and embedded SDK behavior still matter. Quiz performance and inferred knowledge should be treated as potentially sensitive. The local-first principles in [Kleppmann et al.](https://www.inkandswitch.com/essay/local-first/) are a useful architectural reference.

---

## 7. MVP roadmap

### Stage 0 — research and interaction prototype: complete here

- Competitive and learning-science review.
- Working vertical feed and finite horizontal lessons.
- Video, animation, paginated cards, quiz, and interactive model examples.
- Local topic/profile signals, explainable ranking, saves, and reset.
- Source/license attribution and continuous-reading alternative.
- Initial pure recommender tests.

### Stage 1 — useful personal MVP

**Goal:** replace a small portion of the owner’s own random browsing with deliberate learning.

- Choose three or four initial content clusters and author 25–50 rights-reviewed lessons.
- Add concept/objective/prerequisite/difficulty metadata and lesson schema validation.
- Add a separate Review tab with question-first spaced retrieval.
- Add “already know this,” “too easy,” and “too hard.”
- Add JSON export/import for profile, event history, saves, and review state.
- Add transcripts/captions and source-specific attribution at the point of use.
- Test on physical iOS and Android, keyboard-only, VoiceOver/TalkBack, text enlargement, and reduced motion.
- Establish a seven-day delayed-recall baseline before tuning ranking weights.

**Exit gate:** the owner voluntarily returns for review and can demonstrate delayed recall on a sample of lessons; no severe gesture/accessibility or attribution failures remain.

### Stage 2 — public self-hostable beta

- Reproducible content ingestion and rights/factual review checklists.
- Correction history, takedown/contact path, and license compatibility gates.
- One-command static deployment and documented content import.
- Optional Git-based authoring interface.
- Explicit media downloads with storage controls where rights allow.
- Small usability study with general lifelong learners, not only the owner.

**Exit gate:** another person can self-host, import/create a lesson, understand why it was recommended, export their data, and complete/review lessons without developer help.

### Stage 3 — only if a community emerges

- Optional encrypted sync and accounts.
- Creator submission/review workflow and moderation.
- Shared paths, comments, or federation only with a demonstrated user need.
- Consented aggregate priors and collaborative recommendation experiments.
- Sustainability through donations, grants, paid hosting/support, or institutional customization—not a required learner subscription.

Noncommercial content creates advertising/sponsorship constraints; keep the main corpus commercially reusable if those options should remain open.

---

## 8. Metrics and healthy product behavior

### Primary dashboard

- Delayed recall at 7 days; later 30 days when practical.
- Novel transfer accuracy.
- Review completion and subsequent recall.
- Learning gain per active hour.
- Percentage of recommended lessons with assessment evidence.
- Self-reported usefulness, right difficulty, and control.

### Diagnostics, not optimization targets

- Watch time, completion, saves, likes, skips, source click-through.
- Session length, return frequency, and number of lessons consumed.

### Healthy retention

Prefer self-selected learning schedules, voluntary review return, saved-lesson revisits, and sessions that end when the learner’s chosen goal is reached. Monitor unplanned extension, notification dependence, and increased use without improved learning. Avoid streak loss, variable-reward mechanics, and infinite feed consumption as success criteria.

---

## 9. Main risks and mitigations

| Risk | Mitigation |
|---|---|
| Content rights invalidate the catalog | Rights-first manifests, exact versions, per-asset review, compatible license lanes, official embeds, no scraping |
| Short lessons create an illusion of learning | Objectives, retrieval, feedback, transfer, delayed review, coherent paths |
| Feed collapses into familiar entertaining topics | Explicit goals, bounded exploration, diversity/fatigue penalties, review quotas, editable profile |
| Content production becomes unsustainable | Small curated corpus, original simple diagrams, reusable formats, creator-approved sources, no initial bespoke-video race |
| AI-generated errors scale faster than review | Human factual/rights review, source-linked claims, correction history, no unreviewed auto-publication |
| Nested gestures fail on real phones | Physical-device testing, visible buttons, continuous reading, adopt Swiper only if needed |
| External media break offline/privacy promises | Label online media, avoid third-party caching, provide downloadable rights-cleared alternatives |
| Open project still traps learner data | Local default, full export/import, self-hosting, no required account |
| No-subscription model loses continuity | Static low-cost core, portable content, donations/grants/hosting support, avoid fixed infrastructure until needed |
| Scope expands into a full social LMS | Keep creators, accounts, AI tutor, federation, comments, and H5P authoring out of the personal MVP |

---

## 10. Final recommendation

Proceed with the personal MVP, but make the central innovation **learning-aligned openness**, not the vertical feed:

1. A rights-cleared, versioned content package anyone can inspect and reuse.
2. A finite learning atom with explanation, active retrieval, feedback, and review.
3. Transparent local recommendations driven by goals, prerequisites, mastery, and bounded preference signals.
4. Complete ownership of progress and an app that remains useful offline and without an account.

The current prototype is enough to evaluate the interaction. The next valuable artifact is not a more complex algorithm; it is a **small, excellent, rights-reviewed lesson corpus plus a delayed-review queue**. That combination will test whether the product actually teaches, while preserving the simple open-source structure.
