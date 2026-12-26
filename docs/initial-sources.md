# Initial source pack

**Checked:** 26 December 2026  
**Purpose:** a concrete starter allowlist for automated, source-level-trusted lessons. This is not legal advice. Licenses and agency names can change; the ingestion pipeline must re-check each item and asset at fetch time.

**Product direction:** no routine per-lesson editorial review. Use narrow source allowlists, deterministic extraction, explicit provenance, item-level rights checks, and visible “automatically adapted; not independently reviewed” labels.

The machine-readable companion is [`content/initial-sources.json`](../content/initial-sources.json). It is a curated manifest for the first ingestion work and is not yet consumed by the prototype.

## 1. Recommended first wave

Start with six adapters. They give broad general-interest coverage, strong institutional trust, and mostly reusable main-lane material without a complex auth setup.

| First wave | Why |
|---|---|
| **Wikipedia** | Broadest general knowledge; MediaWiki API; deterministic section extraction; CC BY-SA 4.0 text |
| **NASA + NASA SVS** | Space, Earth science, video, and animations; generally US public domain; strong visual lesson material |
| **USGS** | Earth science, water, geology, maps, and data; generally US public domain |
| **Stats NZ** | Trusted NZ society, economy, population, and environment data; CC BY 4.0; official API |
| **DOC Te Papa Atawhai** | NZ nature, conservation, birds, marine life, places; CC BY 4.0 with item-level media checks |
| **NIWA / Earth Sciences New Zealand** | NZ climate, freshwater, oceans, atmosphere, and biodiversity science; site text generally CC BY 4.0 unless indicated |

Add **MfE environmental reporting**, **GeoNet**, **LINZ**, and **NOAA** in the second ingestion wave. Add the noncommercial and embed sources only after a separate lane is implemented.

## 2. Main lane: global sources that can be adapted

Main-lane material is public domain, CC0, CC BY, or compatible CC BY-SA. It can be automatically paginated and published with attribution. Each asset still needs its own rights record.

| Source | Rights | Automatic use | Guardrails |
|---|---|---|---|
| [Wikipedia](https://en.wikipedia.org/) | Text generally [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); see [Wikimedia Terms §7](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use#7._Licensing_of_Content) | Fetch via [MediaWiki API](https://www.mediawiki.org/wiki/API:Get_the_contents_of_a_page), pin the revision, extract approved sections, paginate by section | Prefer **Featured or Good articles** and fail if active maintenance/reliability tags appear. Attribute contributors, link the revision and license, state changes, and license the adaptation CC BY-SA 4.0. Exclude non-free media and handle Commons files per file. |
| [NASA](https://www.nasa.gov/) | NASA-authored content generally [not copyrighted in the US](https://www.nasa.gov/nasa-brand-center/images-and-media/); see also [Brand Center](https://www.nasa.gov/nasa-brand-center/) | Extract NASA-authored pages, images, audio, video, or datasets | Exclude marked third-party material, licensed music, NASA logos/insignia and implied endorsement. Credit NASA and the specific mission/creator. Do not present edited material as official NASA material. |
| [NASA Scientific Visualization Studio](https://science.nasa.gov/svs/) | Generally public domain; [SVS FAQ](https://science.nasa.gov/svs/svs-faq/) warns some visualizations use licensed music | Download/redistribute visualizations as published, or use them as visuals beside extracted SVS page text | Remove/do not redistribute licensed soundtrack unless cleared. Preserve specific credits. |
| [USGS](https://www.usgs.gov/) | USGS-authored work generally [US public domain](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits) | Extract text, diagrams, maps, data, and captioned images | Check captions for third-party credits; credit USGS; foreign copyright and publicity rights can still apply. |
| [NOAA](https://www.noaa.gov/) | Most NOAA-authored content is [public domain in the US](https://www.noaa.gov/office-education/outreach-communication/faq) | Extract NASA-style facts, text, and NOAA-owned images; use data | Exclude content credited to non-NOAA authors. NOAA videos often contain third-party footage; NOAA Ocean Service asks that official infographics not be cropped/modified. Credit the specific NOAA program and do not imply endorsement. |
| [Our World in Data](https://ourworldindata.org/) | OWID-produced charts, data, and articles generally [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); third-party material can differ; see [FAQ](https://ourworldindata.org/faqs) | **Embed official charts or use OWID-authored data/chart downloads**. Use short unmodified excerpts only if following OWID’s exact byline, canonical-link, and no-endorsement rules | Do not repaginate or edit OWID articles without permission. Check the license of every underlying third-party dataset and third-party chart. |
| [Project Gutenberg](https://www.gutenberg.org/) | Many texts are public domain in the US; check each [ebook header and permission policy](https://www.gutenberg.org/policy/permission.html) | Extract underlying public-domain text and paginate by chapter/section | Verify US copyright status per ebook; follow Project Gutenberg trademark/license rules when removing boilerplate for adapted works. Avoid modern introductions, translations, annotations, cover art, and audiobooks unless separately cleared. |

## 3. Main lane: New Zealand sources that can be adapted

| Source | Rights | Automatic use | Guardrails |
|---|---|---|---|
| [Stats NZ Tatauranga Aotearoa](https://www.stats.govt.nz/) | Stats NZ-produced content generally [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) under [Copyright](https://www.stats.govt.nz/about-us/copyright); [API terms](https://portal.apis.stats.govt.nz/terms) confirm that API data is CC BY 4.0 | Use data stories, releases, and [Aotearoa Data Explorer API](https://portal.apis.stats.govt.nz/) data; turn indicators into data cards, charts, and short explanations | Exclude photos, graphics, logos, and anything with a specific copyright statement. Attribute **Stats NZ** in words, link the dataset, state the period, and say when data was adapted. API access requires a subscription key; never expose it in the browser. |
| [Department of Conservation Te Papa Atawhai](https://www.doc.govt.nz/) | DOC material generally [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) under [Copyright](https://www.doc.govt.nz/footer-links/copyright) | Extract species/place/conservation pages and DOC-credited images; use [maps and open spatial data](https://www.doc.govt.nz/maps) and [DOC API](https://api.doc.govt.nz/) | Check every image: caption marks DOC, Creative Commons, or third-party rights. Some APIs require an account/key. Credit DOC and photographer. Do not imply DOC endorsement. Treat live track/hazard information as advisory, not automatically safe. |
| [NIWA / Earth Sciences New Zealand](https://niwa.co.nz/) | Site material generally [CC BY 4.0 unless otherwise indicated](https://niwa.co.nz/about-niwa/terms) | Use **text pages only** initially; extract sections and paginate | Exclude photo galleries (many CC BY-NC-ND), charts, posters, and separately indicated material. Credit NIWA; do not imply endorsement. Item-level check required. |
| [Ministry for the Environment — environmental reporting](https://environment.govt.nz/) | Crown copyright; generally [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) unless otherwise stated; see [Copyright statement](https://environment.govt.nz/about-this-site/copyright) | Extract report narratives, indicators, and data into lessons | Exclude photographs and logos. Credit the Ministry, Stats NZ, and named data providers as required by the report. The Ministry is now part of **MCERT** (Ministry for Cities, Environment, Regions and Transport); preserve the original publication branding and note the transition. |
| [Toitū Te Whenua Land Information New Zealand](https://www.linz.govt.nz/) | Most [LINZ Data Service](https://data.linz.govt.nz/) data is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) under [Attributing LINZ data](https://www.linz.govt.nz/products-services/data/licensing-and-using-data/attributing-linz-data) | Use standard vector data, map tiles, and geography layers to explain places, coastlines, topography, and maps | Use exact attribution: “Contains data sourced from the LINZ Data Service licensed for reuse under CC BY 4.0.” Exclude personal/property layers and treat aerial imagery/elevation/National Imagery separately because attribution varies. |
| [GeoNet](https://www.geonet.org.nz/) | GeoNet content copyright Earth Sciences NZ, licensed [CC BY 3.0 NZ](https://creativecommons.org/licenses/by/3.0/nz/); see [Data Policy](https://www.geonet.org.nz/policy) | Use explainers, historical datasets, and data cards about earthquakes, volcanoes, and geohazards | Attribute GeoNet and sponsors; use DOIs/citation requirements for datasets. **Do not** present live feeds as official public warnings or safety advice; snapshot timestamps and link official [GeoNet hazards](https://www.geonet.org.nz/) / [NEMA](https://www.civildefence.govt.nz/) guidance. |
| [Education Counts / Ministry of Education](https://www.educationcounts.govt.nz/) | Ministry-owned content generally [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); see [Copyright, legal & privacy](https://www.educationcounts.govt.nz/site-info/privacy) | Use education statistics, reports, and data; explain indicators and trends | Exclude third-party copyright material, photographs, logos, and anything with a specific statement. Attribute the Ministry of Education, not the logo. |

## 4. Noncommercial lane: usable personally, keep separate

These sources can go into a personal build, but should not be mixed into a commercial/public advertising build or merged into a CC BY-SA adaptation.

| Source | Rights | What to do |
|---|---|---|
| [Te Ara — The Encyclopedia of New Zealand](https://teara.govt.nz/) | Site [Copyright](https://teara.govt.nz/copyright) says text generally **CC BY-NC 3.0 NZ** unless otherwise stated; some page footers reference CC BY-NC 4.0. Images and media are item-specific | Attribute Te Ara and Manatū Taonga, include publication date/URL, use only noncommercially, check media separately. Record the exact license shown on the item page. Good NZ topics: geography, Māori and Pākehā history, plants/animals, economy, arts. |
| [NZHistory](https://nzhistory.govt.nz/) | Text/podcasts generally [CC BY-NC 3.0 NZ](https://creativecommons.org/licenses/by-nc/3.0/nz/); see [Copyright](https://www.nzhistory.govt.nz/copyright); images/podcasts can be third-party | Attribute Manatū Taonga and include publication date. Exclude third-party media. Good topics: NZ political/social history, Treaty, suffrage, immigration, wars. |
| [OpenStax](https://openstax.org/) | Current/new editions generally **CC BY-NC-SA** after the [April 2026 licensing update](https://openstax.org/blog/openstax-licensing); older pinned editions may be CC BY 4.0 | Use only an exact pinned edition and its license. Keep OpenStax notices per required format; never mix a BY-NC-SA edition into a commercial BY-SA derivative. |
| [MIT OpenCourseWare](https://ocw.mit.edu/) | Most material **CC BY-NC-SA 4.0** under [MIT OCW terms](https://ocw.mit.edu/pages/privacy-and-terms-of-use/) | Use noncommercially, preserve “Courtesy of …” notices, do not mix with commercially reusable BY-SA content. |
| [PhET Interactive Simulations](https://phet.colorado.edu/) | Current regular HTML simulations [CC BY-NC 4.0](https://phet.colorado.edu/en/licensing); code can have separate GPL terms | Prefer the **official embed**, keep the PhET attribution/logo, and use only noncommercially. Do not rehost or edit regular simulations without checking the source-code license. |
| [Khan Academy](https://www.khanacademy.org/) | Videos/content have [CC BY-NC-SA reuse conditions](https://support.khanacademy.org/hc/en-us/articles/202262954-Can-I-use-Khan-Academy-s-videos-name-materials-links-in-my-project) plus branding requirements | Start with official embeds/links only. Do not rehost or excerpt without checking the exact item. |

## 5. Embed, link, or metadata-only sources

| Source | How to use it automatically | What not to do |
|---|---|---|
| **Trusted YouTube channels** (`TED-Ed`, `NASA`, `3Blue1Brown`, `Crash Course`, `Kurzgesagt`, `Veritasium`, `Khan Academy`, `RNZ`, official NZ agency channels) | Discover metadata with the [YouTube Data API](https://developers.google.com/youtube/v3), store video IDs, and play through the official embedded player | Do not download, clip, reupload, transcribe for republication, or cache for offline playback. Embedding is not a content license. Use a channel allowlist and preserve creator attribution. |
| **Our World in Data interactive charts** | Use official embed/iframe or downloaded CC BY chart/data with attribution | Do not copy third-party charts or data without checking their licenses; do not imply OWID endorsement. |
| **Te Papa Collections Online** | Use collection **metadata** under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) to build discovery cards and links; see [Collections API terms](https://www.tepapa.govt.nz/sites/default/files/collections_api_terms_of_use.pdf) | Most collection images are **CC BY-NC-ND** or “No Known Copyright Restrictions”; do not assume they are adaptable. Click through is the safe default. |
| **RNZ, NZ Geographic, Science Learning Hub, Te Papa stories, most news media** | Link or official embed only unless an item explicitly grants a compatible license | Do not treat public availability or educational mission as a blanket reuse license. |

## 6. Concrete starter items

These are specific, live URLs checked during this research. Good candidates for the first fetch tests; use the source-level guards above.

| Starter item | Subject | Source / lane | Rights |
|---|---|---|---|
| [Confirmation bias](https://en.wikipedia.org/wiki/Confirmation_bias) | Psychology / reasoning | Wikipedia — Featured article | CC BY-SA 4.0 |
| [Immune system](https://en.wikipedia.org/wiki/Immune_system) | Biology | Wikipedia — Featured article | CC BY-SA 4.0 |
| [Black hole](https://en.wikipedia.org/wiki/Black_hole) | Astronomy | Wikipedia — Featured article | CC BY-SA 4.0 |
| [Why Is the Sky Blue?](https://spaceplace.nasa.gov/blue-sky/en/) | Physics | NASA Space Place | PD-USGov (third-party exceptions apply) |
| [Earth’s Energy Budget Animations](https://svs.gsfc.nasa.gov/10395) | Earth science / climate | NASA SVS | PD-USGov; check music credit |
| [The Water Cycle](https://www.usgs.gov/water-science-school/water-cycle) | Earth science | USGS Water Science School | PD-USGov |
| [Why is water the “universal solvent”?](https://www.usgs.gov/water-science-school/science/water-qa-why-water-universal-solvent) | Chemistry | USGS Water Science School | PD-USGov |
| [What is eutrophication?](https://oceanservice.noaa.gov/facts/eutrophication.html) | Ecology / oceans | NOAA Ocean Service | PD-USGov; credit NOAA |
| [Why is the sky blue?](https://www.weather.gov/fgz/SkyBlue) | Physics / weather | NOAA National Weather Service | PD-USGov; credit NOAA/NWS |
| [CO₂ and Greenhouse Gas Emissions](https://ourworldindata.org/co2-and-greenhouse-gas-emissions) | Climate / data | Our World in Data | Article/chart CC BY 4.0 with OWID conditions; embed chart or use data |
| [The Federalist Papers](https://www.gutenberg.org/ebooks/1404) | History / civics / primary text | Project Gutenberg | Public domain in US; check edition |
| [Kiwi](https://www.doc.govt.nz/nature/native-animals/birds/birds-a-z/kiwi/) | NZ biology / conservation | DOC | CC BY 4.0 unless image/note differs |
| [Our Marine Environment 2025](https://environment.govt.nz/publications/our-marine-environment-2025/) | NZ oceans / climate | Ministry for the Environment + Stats NZ | CC BY 4.0 except photographs/logos; credit both agencies and data providers |
| [Aotearoa Data Explorer](https://portal.apis.stats.govt.nz/) | NZ statistics / data | Stats NZ | CC BY 4.0; API key required |
| [Te Ara: Kiwi](https://teara.govt.nz/en/kiwi) | NZ natural history / culture | Te Ara | CC BY-NC 3.0 NZ / page-specific; images item-specific |
| [The Treaty in brief](https://nzhistory.govt.nz/politics/treaty/the-treaty-in-brief) | NZ history / civics | NZHistory | CC BY-NC 3.0 NZ; images item-specific |
| [Wave Interference](https://phet.colorado.edu/en/simulations/wave-interference) | Physics | PhET | CC BY-NC 4.0; official embed only initially |
| [Earthquake and volcano data](https://www.geonet.org.nz/) | NZ geohazards | GeoNet | CC BY 3.0 NZ; use Data Policy/DOI citations; not live warnings |

## 7. Suggested automated allowlist rules

### Main lane

```text
source.allowlisted == true
and source.lane == "main"
and item.license in [PD-USGOV, CC0, CC-BY-4.0, CC-BY-SA-4.0, CC-BY-3.0-NZ]
and item.assets.every(asset => asset.rights == cleared or excluded)
and required_attribution_present
and transformations == deterministic extract / section paginate / embed
and no active quality/maintenance tag for curated encyclopedias
```

### Noncommercial lane

```text
source.lane == "noncommercial"
and item.license matches exact item page (for example CC-BY-NC or CC-BY-NC-SA)
and build.noncommercial == true
and no incompatible BY-SA mixing within one derivative lesson
```

### Embed-only

```text
provider.official_embed_url exists
and item.embedding_allowed == true
and no download, rehost, transcript republication, or offline cache
```

## 8. What to exclude from automatic publication

- Third-party media on NASA, NOAA, Te Ara, NZHistory, DOC, MfE, NIWA, or Te Papa pages without an explicit reusable license.
- LINZ aerial imagery, elevation, National Imagery, and personal/property layers under the standard general permit.
- NIWA photo galleries, charts, posters, and separately marked material.
- NOAA videos and official infographics that contain third-party footage or cannot be reproduced unmodified.
- OWID third-party charts/data and edited OWID articles without approval.
- OpenStax/MIT OCW/new-PhET material in a commercial build.
- Any live safety, emergency, medical, legal, or financial advice treated as authoritative without a direct official link and timestamp.
- Scraping Deepstash, TikTok, commercial summaries, YouTube downloads, paywalled material, or ordinary websites.

## 9. First adapters to implement

1. **Wikipedia** — exercise revision pinning, quality gates, section pagination, and CC BY-SA attribution.
2. **NASA/NASA SVS** — exercise video/animation records, music exclusion, and NASA credit rules.
3. **USGS** — exercise public-domain page extraction and images with credits.
4. **Stats NZ** — exercise API-key handling, numeric data cards, chart rendering, and adapted-data attribution.
5. **DOC** — exercise NZ official-source extraction and per-image rights labels.
6. **NIWA + MfE** — exercise text-only extraction from agencies with more nuanced image exclusions.

After those work cleanly, add GeoNet, NOAA, and LINZ; then implement the separate noncommercial and embed lanes.
