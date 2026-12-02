# CLAUDE.md: Ibaraki Flora Map

A map of photogenic seasonal places in Ibaraki Prefecture (flowers, autumn leaves, illuminations) showing **how far along each one is right now**. It's a web app (installable PWA) in Japanese and English. Owner: R, building this alongside a day job. Target: soft launch for the 2027 plum season (late Jan–Feb), with spring (cherry, nemophila, azalea) as the real test.

Edges over existing listing sites:
1. User friendliness. Smooth, easy-to-navigate map; easy to identify pins, necessary info on details pane in a readable format.
2. Timely, accurate reporting. Official reports, projections, (future) social media and/or user reports
3. Discovery. Find places you didn't know about. This will likely involve putting places without official reports, as those are generally the most well-known.

**This file is the source of truth for rules.** Where `reference/plan.md` disagrees with it, this file wins.

**Glossary:** `GLOSSARY.md` defines project terms (place, planting, edition, estimate, season…). Read it when a term is unclear, and add to it when a term gets a project-specific meaning.

**Terminology:** the word is **place** everywhere (code, IDs, folders, UI, docs). `reference/plan.md` or other docs may say **spot**, read it as place.

## Reference material (in `reference/`, exported from claude.ai)

| File                                      | What it is                                                                                                                   | How to treat it                                                                                                                                                                                                          |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `reference/plan.md`                       | "Ibaraki Flora Map — Long-term plan": goals, roadmap, reasoning behind the rules, operations, parked ideas                   | **Planning document.** Holds no rules. When a decision becomes a rule, it goes here in CLAUDE.md and plan.md keeps only the why.                                                                                         |
If a file is missing, ask R to export it rather than guessing at its contents.

## Stack (R trusts this choice; flag anything that turns out wrong)

- **Front end:** Vite + React + TypeScript, MapLibre GL JS.
- **Basemap:** Protomaps (light style). One PMTiles file, `tiles/ibaraki.pmtiles` (Ibaraki bbox, zoom 0–13, ~35 MB; zoom 15 was >100 MB), committed to git so the GitHub Pages test site can serve it (GitHub's limit is 100 MB per file, hence zoom 13). It's over Cloudflare Pages' 25 MiB file limit, so production will load it from Cloudflare R2 (`VITE_TILES_URL`). Replace the file only when needed: git keeps every version (recipe in `README.md`). MapTiler Streets is the fallback only if labels or polish fall short (ask first; it's paid).
- **Data:** YAML and CSV in this repo, built into static JSON at build time. No database, no server.
- **Hosting:** Cloudflare Pages.
- **Status pipeline (Phase 2):** the watcher is TypeScript (Node) on a GitHub Actions cron, reusing `src/lib/schema.ts` and `src/lib/status.ts` (no second copy of the schema or season rules). It fetches the sources, reads pages whose content changed with an LLM (behind one interface, so the provider can change; Gemini API free tier first; any key is a GitHub secret, and a paid one has a spending cap), and proposes status rows and festival/illumination date changes in **one rolling pull request**. R merges, edits or rejects it; nothing is published without that merge. Each run appends one line per source to a log in `watcher/` (fetched, unchanged, changed, failed, proposed), committed to the PR's branch, so a PR is always open. **The PR's description is the morning digest** (no email or LINE): proposals and flags (flags grouped by kind, then by place; see Flags), rewritten each run, ending with the last run's time and counts (checked / changed / failed), so a quiet day still shows the watcher ran. R approves by merging; bigger edits and new rows go through a Statuses tab in the photo tool (dev-only, on the watcher branch; Phase 2; the tool gets a broader name once the tab exists).
- **PWA:** manifest + service worker (offline shell; data cached with a short TTL).

## Repo layout (target)

```
data/
  places/<prefecture>/<municipality>/<place-id>.yaml
                              # one place + its plantings, illuminations and closures
                              # e.g. places/ibaraki/mito/kairakuen.yaml
  festivals/<prefecture>/<festival-id>.yaml
                              # by prefecture only: a festival can span municipalities
  sources.yaml                # every status source
  species.yaml                # ~20 broad species, ja/en names, starting_days
  statuses.csv                # append-only status log
  closures.csv                # append-only one-off venue closures
scripts/
  build-data.ts               # YAML/CSV -> public/data/places.json, with validation
  pin-photos.ts               # photos/species/ -> cropped 192 px squares in public/photos/pins/
  clean_sheet.py              # retired: load/save for the staging sheet
  build-clean-sheet.py        # retired one-off: original sheet -> staging sheet
  import-sheet.py             # retired one-off: staging sheet -> data/ (run 2026-11-25; locked)
watcher/                      # Phase 2
tools/
  photo-tool/                 # dev-only page (npm run photo-tool): edits a place's `photos` list
                              # (order, credit, license, focus_y); writes only that YAML block.
                              # New tab: creates new places, festivals and sources
                              # Phase 2: a Statuses tab (approve, edit or add status rows on the
                              # watcher branch, schema-checked before writing), then a broader name
src/
  lib/schema.ts               # zod schema for data/ + types for the app (one definition)
  lib/status.ts               # pure stage/visibility logic (tested)
  ...
reference/                    # exports listed above
  staging/
    draft-list-clean.xlsx     # retired 2026-11-25: archive only, never edit or re-import
    import-report.md          # data to-do list from the import: tick off items as data/ is fixed
    prototype.html            # the prototype listed above
photos/species/               # species close-up originals (pin_photo files)
photos/places/<prefecture>/<municipality>/<place-id>/
                              # every on-location photo taken at that place (place, planting and
                              # illumination `photos`); same path as the place's YAML
GLOSSARY.md                   # project terms
```

## Data rules

- **IDs:** readable, permanent slugs, e.g. `kairakuen`, `kairakuen-ume`, `mito-ume-matsuri`. Never rename one once it's live. Place IDs are public (every shared link carries `?place=<id>`); the others are internal, but status rows and the watcher's state hold them. Naming rules (2026-12-02; copied under the Photo tool's New tab in `README.md`: change both), applied when an ID is created: an older ID that a later addition puts at odds with a rule keeps its name.
  - **Spelling:** Hepburn without macrons, long vowels written once (`kodokan`, `kanko`, `ryujin`); hyphens between words, a proper name as one word (`kairakuen`, `tsukubasan`, `senbako`); の, brackets, 第N回 and years dropped; katakana loanwords in English (`flower-park`, `illumination`, `lightup`).
  - **Prefecture and municipality folders:** the name without 県/市/町/村, one word (`hitachiota`, `tsukubamirai`).
  - **Place:** its Japanese name, with generic words (国営, 公園, 園, の滝, の丘, の森, 渓谷) dropped while what's left stays recognisable and unique; otherwise keep `park` or put the town first (`kasumigaura-park`, `kawachi-fureai`).
  - **Species:** the everyday name, English where that's in common use (`rose`), else romaji (`ume`, `hanamomo`); a species split off another in the list is `<parent>-<modifier>` (`kochia-green`, `sakura-kawazu`).
  - **Planting:** `<place-id>-<species-id>`. Where a place has two or more plantings of one species, any with a `species_variety` uses the variety in romaji instead (`itako-ayame-hanashobu`).
  - **Illumination:** `<place-id>-illumination`. Its editions have no ID, only `season` (`2026-27`).
  - **Festival:** `<where>-<flower>-<type>`: where = the town or place its name gives, else the place ID; the flower as the name says it in Japanese; type `matsuri` for any festival or event, `lightup` for a light-up (`mito-ume-matsuri`, `kairakuen-momiji-lightup`). Editions: `<festival-id>-<year>`.
  - **Source:** `<subject>-<kind>`: subject = the place ID when everything it covers is at one place, else the festival ID; kind `status` if it covers a planting, else `event`. Where two would clash, the index one ends in `-news` instead (`heiwa-dori-news`).
  - **Checks:** `check-data` fails on a planting ID that doesn't start with its place ID or an illumination ID that isn't `<place-id>-…-illumination`; the rest is by eye.
- **`data/` is the master copy** (since 2026-11-25). Edit the YAML/CSV directly; the staging sheet is an archive. Open data to-dos live in `reference/staging/import-report.md`.
- **Private fields:** `editor_notes`, `vetted_against` and `window_raw` are for R and the build checks only; never show them in the app. The full list of fields kept out of `places.json` is `PRIVATE_KEYS` in `src/lib/schema.ts` (also `pin_photo`, `provisional`, plantings' `tree_total`, statuses' `note` and `date_basis`, closures' `reason` and `source`). Every other field is published, shown or not, so public free text (`note_ja`, `*_ja`) is written for visitors only.
- **Hierarchy:** a place file nests what belongs only to that place: plantings (with photos), illuminations (with editions) and closures. Festivals, sources and statuses are separate and link by ID: a festival lists `place_ids` and the `planting_ids` it celebrates (required: 開催中のイベント goes by them), a source lists the plantings, festivals and illuminations it covers (`planting_ids`, `festival_ids`, `illumination_ids`: each optional, at least one), and status rows use `planting_id`.
- **Folders:** prefecture and municipality folders use romaji slugs (`ibaraki/mito/`); the file holds both the Japanese name (`municipality: 水戸市`) and the folder's slug (`municipality_slug: mito`). The build fails if the folder and the file's `prefecture`/`municipality_slug` disagree, or if one `municipality` has two different slugs. `municipality_slug` is for the build only, kept out of `places.json`. The folder is not part of the ID: if a municipality merges or is renamed, move the file (and its photo folder) and keep the ID.
- **Place IDs are unique across all prefectures** (build fails on duplicates).
- **Every place** has `prefecture`, `municipality` and `municipality_slug` from day one.
- **`enabled`** (required, `true`/`false`) on every place. `false` = as if the place didn't exist, on the site and in the watcher: the build drops it, its status and closure rows, its IDs from festivals and sources, and any festival or source left covering nothing. The file is still schema-checked and its IDs stay reserved. New places start disabled.
- **Coordinates:** one point per place (main entrance or viewing area). `geocode_precision` is `lot` or `block` (from the GSI geocoder), `manual` (placed by hand by R) or `approximate` (neighbourhood only, still to place). Optional free-text `point_note` says where the point is ("entrance", "parking lot").
- **A planting goes in only if a visitor could reasonably make a trip for it:** the venue holds a festival or event for it, posts status reports for it, or lists it as a highlight of that season (not one line in a full list), or guides list the place as a spot for that flower. Occasional social-media posts don't count (a slow-season filler post isn't promotion). Why: a minor planting alone in season fronts the pin and suggests an outing that isn't there (ひたち海浜公園's 梅, removed 2026-12-01; git history keeps it).
- **Features have a `kind`:** `bloom`, `foliage` or `illumination`. A place can hold several.
  - **bloom/foliage:** broad `species` (from species.yaml) + optional free-text `species_variety`, plus `usual_window` as month + third (`"04-2"` = mid-April): the typical **見頃** period, as sources state it (例年の見頃). The sheet only gives text like "4月上旬". Convert it, and mark every converted window `provisional: true` until checked against past data. Optional `featured: true` marks a place's flagship flora (see Pin choice).
  - Windows are a list, so roses (spring, autumn) can have two. Species-varieties that bloom weeks apart at one place (八重桜 and ソメイヨシノ) are separate plantings. A variety whose usual window doesn't overlap its species' is a different outing, so it becomes a species of its own (`sakura-kawazu`, 河津桜); one that overlaps or follows on stays a `species_variety` (八重桜, ヤマザクラ). Kochia is two species, `kochia-green` (bloom) and `kochia-red` (foliage), each with its own planting.
  - **What counts as an illumination:** a light show whose run outlasts the plants it lights (or that lights no planting). It is judged by the whole event, never split into parts: Moonlight Rose Garden runs past the roses, so both its parts are one illumination. A light-up that ends with its plants (もみじ谷, 花貫 紅葉, あじさい, sakura light-ups) is not a feature: it's a festival linked to the planting, or `night_events_ja` on the planting's festival, so the planting keeps its stage ring.
  - **Illumination scope:** only illuminations at a park, garden or natural site, the kind of place people already visit for the season. Street, plaza, station and shopping-centre displays are out (ヒタチ スターライト at 日立シビックセンター was removed 2026-11-28; git history keeps it).
  - **illumination:** an edition per season with `from`/`to` dates, nightly `hours` by date range (かわち's change on 1/13), and `dates_announced: true|false`. Hours rows may nest, as sources state them (the whole run plus a 大晦日 night inside it): the shorter row applies. Rows that partly overlap or repeat the same dates fail the build. Closed days are not stored here (see Closures). Rain cancellation (きらくやま) is a note only.
  - **Cancelled:** a festival or illumination edition may have `cancelled: true`, with or without dates (any dates are ignored). It never runs: no festival dot, no gold pin, no borrowed dates. A cancelled **illumination** is シーズン外 for that season, its row reading 「今シーズンは中止」 / "Cancelled this season". A cancelled **festival** shows in the place page's イベント section with a 中止 tag and 「2027年は中止」 / "Cancelled in 2027" (name, tag, that line, official links and social media links only; fees, parking and night events are hidden), from the start of its plantings' season until they pass 見頃. A postponement is just new `from`/`to` dates.
  - **Festival edition IDs end in their year** (`mito-ume-matsuri-2027`), matching `from` when there are dates (the build fails otherwise). That year is the one in 「2027年は中止」.
- **Photos** (each with a required `license`, and a `credit` unless the license is `own`: R's own photos have no credit, and the build fails if one has; species close-ups in `photos/species/`, on-location photos in `photos/places/<prefecture>/<municipality>/<place-id>/`):
  - **Pin images are species close-ups**, not location shots: `pin_photo` in species.yaml. A planting can override with its own `pin_photo` where its variety looks different (八重桜). Order: planting override → species photo for its kind → code-drawn placeholder. The same square is used on the pin, the list row and the feature row on the place page. A species' `pin_photo` file is named after the species: `photos/species/<species id>.<jpg|jpeg|png|webp>` (`ume.jpg` for `ume`); the build fails otherwise. A planting override's file is free-named.
  - **Species close-ups never appear in a place's photo strip**: they weren't taken at that place. The strip shows the place's own `photos` (files in `photos/places/<prefecture>/<municipality>/<place-id>/`, each with credit and license) in list order, below the name, edge to edge at 2:1, one photo at a time: swipe sideways on touch screens, ‹ › with a mouse, dots for position, and the current photo's credit (credit only: `license` is R's record of the terms and isn't published; a photo whose license requires showing it, such as Creative Commons, needs a change here first). Strip only: no full-size view. No photos → no strip; debug builds show a grey placeholder there instead.
  - **Crop:** a `pin_photo` may have `crop: { x, y, size }`: the square's centre at x%, y% of the photo's width and height, its side as size% of the shorter side. Without it, the largest centred square. A square that runs off the photo fails the build.
  - **Resizing:** `build-data.ts` (via `scripts/pin-photos.ts`, using sharp) writes each crop as a 192 px WebP to `public/photos/pins/` (git-ignored, regenerated on build) and puts its URL in the planting's `pin_src`. The app never loads the originals. Each of a place's `photos` is cut to a 2:1 band (`HEADER_ASPECT` in `src/lib/photos.ts`, shared with the page and the photo tool) and saved as an 800 px wide WebP in `public/photos/places/` (the public place's `photos`: `src`, `credit`). Each band is the photo's full width, moved up or down so the point `focus_y`% down the photo (optional, default 50) is as near its middle as the photo's edges allow; a panorama wider than 2:1 keeps its centre. Plantings' and illuminations' `photos` aren't resized yet.
  - **Illuminations share one pin image** (for now): the `pin_photo` of the `illumination` entry in species.yaml (`kind: illumination`, no `starting_days`, file `photos/species/illumination.<ext>`), else the placeholder. Only that entry may have that kind, and no planting may use it (build fails). An illumination's own `photos` are on-location shots for the place page, never its pin.
  - **Plantings' `photos`** are place-specific shots for the place page, falling back to the species close-up.
  - **One folder per place:** the place's, its plantings' and its illuminations' `photos` all live in `photos/places/<prefecture>/<municipality>/<place-id>/`, mirroring `data/places/`; `file` is the bare filename. If a place's YAML moves folder, move its photo folder too: a photo folder that matches no place path fails the build. Originals are committed to git (git keeps every version), so shrink them to about 2000 px on the long side before adding. The photo tool (`npm run photo-tool`, see README.md) is the usual way to list them and set credit, license and `focus_y`. Its Species tab sets each species' `pin_photo` (license, credit, and `crop` by dragging a circle, with real-size pin previews); species.yaml only.
- **Bilingual fields:** `name_ja`, `name_en`, `name_kana` for places; optional `name_en` for festivals and illuminations; hours, closed days, fees, parking and night events as free text per language (`*_ja`, optional `*_en`, translated by R, never machine-translated); English mode falls back to the Japanese text while `*_en` is empty. A festival's `fee_*`, `parking_*` and `night_events_*` hold only what's true every year, written without dates; that year's details (dates, prices, counts) go on the edition, which may have the same six fields. The build fails on a year (`2026年`, `2026:`, `2026-04-14`) in the festival-level ones.
- **Pets and disabled parking** (place YAML, optional; empty = not shown): `pets` is `allowed` or `not_allowed`, with optional free-text `pets_note_ja` / `pets_note_en` for conditions (リード着用, 一部エリア不可, まつり期間中は不可: festival-only rules go in this note too). `accessible_parking` is `true` or `false`. Shown as ペット同伴：可 / 不可（補助犬は可） (Pets: Allowed / Not allowed (assistance dogs welcome)), the note in brackets after the value (可（リード着用） / Allowed (on a leash); after 不可 it shares the brackets: 不可（補助犬は可、駐車場まで可）), and 障害者用駐車場：あり / なし (Parking for disabled visitors: Available / None). The app adds 「（補助犬は可）」 to every 不可 itself: under 身体障害者補助犬法 facilities open to the public can't refuse assistance dogs.
- **Official links:** a place's `official_urls` may list several (shown by site name under 公式サイト); a planting, an illumination, an illumination edition, a festival and a festival edition have `official_url`, a single URL (a list fails the build), so no two links on a row share a label. Where there are two candidates, keep the organiser's or venue's own page, else the most complete one.
- **Social media** (place and festival YAML, optional): `social_urls`, a list of profile URLs for accounts run by the place itself or by the festival's organiser. Not a general tourism account covering many places, unless it's the festival's organiser; not plantings (accounts are per venue or event); illuminations only once a real one needs it. The platform comes from the domain (`src/lib/social.ts`: X/Twitter, Instagram, Facebook, YouTube, LINE, TikTok); any other domain fails the build. Visitor links only, never fetched: an account that becomes a status source goes in `sources.yaml` under the X/Instagram rules. Shown as text links named after the platform (`Instagram ↗`): a place's in practical info as SNS / "Social media", a festival's on the same row after its official links in イベント. No embedded feeds.
- **Ranges:** Japanese uses 〜 (U+301C), in data and in app strings (`日没〜21:00`, `2月下旬〜3月上旬`); the build fails on `–`, `—`, `~` or `～` in a public `*_ja` field (private fields are exempt). English app text uses `–` (`late Feb – early Mar`). English fallback shows the `*_ja` text as is, 〜 included.
- **closures.csv** is append-only: `place_id, date, reason, source`. A row beats the place YAML for that date.
- **statuses.csv** is append-only for real reports: a wrong row (misread, typo) is fixed or deleted, and git keeps the history. `check-data` fails on a confirmed row lower than an earlier confirmed row in the same season, and warns on a row outside every season (kept but unused). Columns: `planting_id, date, date_basis, level, kind, source_id, raw_text, detail, note` (each defined in GLOSSARY.md, "statuses.csv columns"). `date_basis` (private; required on official, admin and user rows, empty on forecast and usual rows) says where `date` came from, in this order of preference: `as_of` (the date the source says the status describes), `published` (the post's date) or `fetched` (the day the page was read, by the watcher or R). It's a record only: the app uses `date` as is. One level per planting per row: breakdowns by part (早咲き/遅咲き, 紅梅/白梅, park areas) go in `note`; a part that matters on its own becomes its own planting. `kind` is official / admin / user / forecast / usual. `admin` = from R or an agent reading a photo (R transcribing an official page is still `official`, and so is a watcher-proposed row from an official page once R approves it). Forecasts are rows with `kind: forecast`. official, admin and user rows are confirmed; forecast and usual are estimates.
- **Rows from X or Instagram:** store the post ID, post time and derived level only. **`raw_text` stays empty.** Both platforms require stored post content to be deleted when the original is. (Open question from R: whether storing anything from X/Instagram is needed at all; the purpose would be reading photos to judge stage.)
- Dates are ISO (`2027-02-22`) in Japan time. Each YAML file has a `schema_version`.
- Empty optional fields are fine: hide them in the UI, never show "unknown", never guess a value.

## Status and display logic (port from the prototype, then unit-test)

**Bloom scale (levels 0–4):** 開花前 / 咲き始め / 見頃 / 見頃過ぎ / シーズン外. In English: Pre-Bloom / Bloom Started / Peak / Post-Peak / Out of Season. Leaves use 青葉 / 色づき始め / 見頃 / 見頃過ぎ / シーズン外. In English: Green / Turning Color / Peak / Post-Peak / Out of Season.

- **Level 0 names a state, never a promise** (開花前, 青葉). Flowers used まもなく until 2026-12-01: it read as "見頃 soon", when 咲き始め comes next and 見頃 can be weeks away (3–5 for plum). まもなく stays for illuminations only, where "soon" is literally true.

- Mapping rule: anything before 7分 = 咲き始め; 7分 to 満開 = 見頃; 散り始め / 見頃後半 / 色あせ = 見頃過ぎ.
- A share of the planting in bloom instead of 分 (約30%, 約2割, or a tree count like 弘道館's 55本): under 20% = 開花前, 20–69% = 咲き始め, 70% and up = 見頃; the source's words win only when they say 見頃 or later (a count post's 「開花しています」 isn't a stage). A count is divided by the total the page gives, else the planting's private `tree_total`. The model only copies the numbers; the watcher's code does the division and the mapping.
- The level is for the planting as a whole. A report of a few flowers or one early tree (一輪咲きました, 早咲きの八重寒紅が開花) is 開花前; 咲き始め needs the planting itself to have started (a 分咲き figure, or the source saying it's starting overall). Early or late parts go in `note`.

**Visibility:**

- **Without a report, 咲き始め runs for the species' `starting_days` before the usual window** (species.yaml, an integer per species; 7 to start with, tune per species). **Tune it to the late end of observed starts:** an estimate that shows 咲き始め after the bloom has started is better than one that shows it before (many places never get a report). ume is 21 (弘道館/偕楽園 2026: clearly started 1/30, window from 2/21), so its season opens 35 days before the window.
- **Level 0 (開花前 / 青葉) only in the 14 days before 咲き始め starts** (`LEAD = 14`, a single constant).
- Outside the lead window an off-season feature is **シーズン外**.
- **シーズン外 is hidden from the map and list by default.** The すべての時期 stage filter shows everything, with "次回 例年 2月下旬〜" text.
- **No countdowns** (no "あと12日"), for flora, illuminations or festivals: flora start dates move every year, and dated events show their dates instead (see Illumination states).

**Freshness** (fresh / aging limits in days): 開花前 7/14, 咲き始め 3/6, 見頃 4/8, 見頃過ぎ 3/6.

- Fresh: solid ring. Aging: solid ring, with the age shown prominently.
- Stale fallback order:
  1. a forecast newer than the last report;
  2. else the last confirmed stage, shown as an estimate;
  3. the usual window only if there's been no report this season: `starting_days` before the window = 咲き始め (half filled), the 14 days before that = 開花前, inside = 見頃, first third of a month after = 見頃過ぎ, then シーズン外. All estimates.
- **Season:** a planting's usual window plus its 咲き始め and 開花前 periods before and the following month after. For an illumination, the season is its edition. Reports from outside the current season never carry into it.
- **A report dated before its season starts is saved (the watcher flags it) but not used.** Seasons are fixed by the usual window: a planting whose reports keep arriving early needs a longer `starting_days` or an earlier window, not a rule.
- **Never go backwards** within a season. Never advance a stale status on a guess: only a forecast, or the usual window when there's no report, may set the level. One exception: once the usual window is over, a stale 見頃 or 見頃過ぎ (report or forecast) follows the usual window down, 見頃過ぎ for 10 days then シーズン外, so a last 見頃 doesn't linger through the season's 30-day tail; a stale 開花前 or 咲き始め is left alone (a late year), and a fresh or aging report always wins. A stale status shows as an estimate with its last check date (最終確認); there is no separate "no recent info" state (dropped 2026-12-01). Statuses older than 60 days are ignored.
- A status's date is the source's own "as of" date, else its publish date, else the fetch date; record which.

**Illumination states:** まもなく (within 14 days of start) / 点灯中 / シーズン外 (otherwise). English: Soon / Lit / Out of Season. An illumination has no closed state of its own: closed days come from the place (see Closures), and 本日休園 on the place's name says it.

**Dates and lighting hours:** shown the same from the lead-up to the last night (no "tonight", no "until", no countdown). Illuminations and festivals both show 期間 / "Dates" (`12/1〜12/25`, English `12/1 – 12/25`); illuminations also 点灯時間 / "Lighting hours". The hours come from the edition's `hours` rows in date order: a row covering the whole run shows its hours alone, any other its dates first (`17:00〜21:00、1/13〜2/14 17:00〜20:00`), a note in brackets after its row. On the place page an announced illumination shows 期間, 点灯時間 and 料金 as rows; a festival shows 期間 above its fees, parking and 夜の催し. The list row is one line: 期間, then the longest row's hours as the secondary part. A placeholder illumination shows 「日程未発表（昨年の日程で表示）」 instead, a cancelled one 「今シーズンは中止」. A festival's light-ups and night events (UME The Lights included: it lights the plum and ends with it, so it isn't an illumination) all go in `night_events_*` as free text, one entry each, written as: what it is, its dates if they differ from the festival's, the hours, then any note in brackets (`ライトアップ・水中華 6/20〜7/12 夕暮れ〜20:00（金土は21:00まで）`), entries separated by 、. Nothing computes from it, so it has no structure.

**Closures:** belong to the venue, not to a feature. Place YAML `closures` holds only a weekly day off, fixed yearly dates, explicit `dates_closed` / `dates_open` and `periods_open`, plus `source_url` and `valid_until`. One-off closures go in append-only `data/closures.csv`. Precedence: closures.csv > dates_open/periods_open > dates_closed/fixed_dates > weekly. **No rule engine** (no runtime 祝日 shift or "first Tuesday" logic: those are written out as dates). Display: 本日休園 pill next to the place name in the list and place page; never on the map. A lit illumination at a closed place keeps its gold pin; only the list and place page show 本日休園. 不定休/unknown → no pill, "公式サイトで確認".

**Pin and filter rules:**

- **Pin choice per place** (one function, fixed order; the list, group pins and name collisions use the same order): by tier, 見頃 or lit illumination > 咲き始め > 見頃過ぎ > level 0 (開花前, 青葉, and illuminations at まもなく) > シーズン外. Within a tier, in order: confirmed before estimate (an illumination is confirmed when `dates_announced: true`); fresh before aging (announced dates count as fresh); a planting with a report before an illumination; `featured`; 咲き始め higher %, level 0 sooner start; ID. End dates don't affect the order. `featured` never moves a feature to a different tier. Venue closed days never affect the pin.
- **Place page order:** illuminations in their run, then plantings and illuminations in a rolling year from today: in season first (earliest start on top), then upcoming by start date, finished ones last. On 4/15 at ひたち海浜公園: スイセン first, 梅 last.
- **Place page** (opened by tapping a pin or a list row): replaces the list in the side panel, which sits left of the map. Top to bottom: name with 本日休園 pill (English mode adds the Japanese name below; no reading or city in the header); photo strip with the current photo's credit, if any; features in season (開花前 and まもなく included) in page order under a シーズン中 heading, set larger than the other section headings (stage, confirmed or estimate, status line, usual window, then a row of links: 最新情報 / "Updates" to the source while the status line comes from it (a report, stale included, or a forecast with a source; never for the usual window; for an illumination, an edition with `dates_announced: true` or `cancelled: true`, never last season's borrowed dates), and 紹介ページ / "About" for the feature's `official_url`, a general page about it, shown all year (for an illumination, the shown edition's `official_url` if it has one, else the illumination's: a page made for one season goes on its edition, never shown with last season's borrowed dates); an official URL equal to the source is shown once, as 最新情報); イベント / Events (see below); practical info (hours, closed days, fees, parking, disabled parking, pets, よみ in Japanese mode only, full address as 茨城県 + municipality + `address_ja`, official links, social media); シーズン外 features last.
- **イベント / Events section** (place page): the place's festivals, each with a tag: 開催中 / "On now" (running today, with dates), 開催予定 / "Upcoming" (announced dates still ahead, shown while a planting it celebrates is in season, with dates), or 中止 / "Cancelled" (see Cancelled). In that order, 開催予定 by start date. Only 開催中 gives the blue dot on the map pin. Official link, labelled 開催情報 / "Event info": the shown edition's `official_url` if it has one, else the festival's. Fees, parking and evening events the same way, per field pair: the edition's if it has the `_ja` or the `_en`, else the festival's. A page made for one year (`springrose2026`, a dated PDF or news post) goes on that edition; a page the organiser keeps and updates each year goes on the festival.
- **Opening a place never moves the map** (desktop; phones: see Phone layout). The selected pin is about 1.3× larger, on top, with its name shown. While a page is open the filter bar's row shows 「← 一覧に戻る」 above the panel instead of the chips (desktop; no filter changes, no map jump).
- An open page has its own address (`?place=<id>`): browser Back closes it; switching to another place replaces the address, so one Back always returns to the list. A link with no map view opens centred on the place (about zoom 12); a link to a place the current filters hide resets both to their loosest (すべての時期, すべての種類).
- Clicking an empty part of the map, ←, Esc or browser Back clears the selection.
- **Clock badge** ("peak within ~5 days"): **not drawn for now** (2026-11-28); `status.ts` still works it out (`peakSoon`, shown in debug mode). If it returns: only where an **official report**, or an illumination's **announced** dates, backs it. Never from a usual window alone.
- **List:** shows the places that pass the filters **and** are inside the visible map area (so it stays short when the map covers all of Kanto), best pin first; updates once the map stops moving. A count line at the top: 「一覧（Nか所）」 / "List (N places)" (N = the places listed; no total). It's also the phone sheet's peek line, and on phones the 一覧 tab (see Legend). No show-all button.
- **Status lines** (list and place page): the main part, then the secondary part (source and age, lighting hours, last check) in smaller muted text on the same baseline after a 1 em gap, wrapping as one piece: `3分　公式（2日前）`, `11/7〜11/29　日没〜21:00`, `最終確認 1/30`; English `3分　Official (2 days ago)`, `11/7 – 11/29　16:30〜20:00`. Source and age are always secondary, even with nothing before them. An aging report turns only the secondary part bold amber. No `·` separators.
- **Filters:** two chips, each opening a single-choice menu.
  - **Stage filter:** シーズン中 (default: everything except シーズン外), 見頃のみ, 開催中のイベント (a planting with a festival on today, via the festival's `planting_ids`), すべての時期.
  - **Feature filter:** すべての種類 / "All types" (default), then each species with a planting, in rolling-year order (in season first, earliest start on top, then upcoming by next start; a species' start is its earliest planting's), then イルミネーション last.
  - A place passes when one of its features matches both (見頃のみ + 梅 = a 梅 planting at 見頃), and that feature fronts the pin.
  - A chip shows its current value; one not at its default has a × (its own tap target, separate from the menu) that resets that chip only.
  - Each menu leaves out what would show no place given the other filter, counted over all places (not the visible area, like the legend): stage options are greyed, feature options are hidden. A × is greyed when its default option is. The chosen option always stays listed.
  - 見頃のみ and 開催中のイベント are about plantings only: with イルミネーション they're greyed. No 点灯中 option: イルミネーション + シーズン中 shows lit and upcoming illuminations.
  - Menus are text only, no counts. On phones too the menu drops down under its chip, scrolling rather than reaching the sheet's peek line. Choosing, a tap outside or Esc closes it (Esc closes the menu before the legend card or the selection).

**Map UI:**

- Photo pins. **The ring colour is the stage**: 開花前 / 青葉 #E7E5E4 (empty track, photo in colour), 咲き始め #E0457B (fills clockwise with bloom % from the 分咲き figure; half when the source gives words only, which is the norm for leaves), 見頃 #B0245C, 見頃過ぎ #9E7F89 (photo partly faded). Leaves: #E9A23B / #C2410C / #A88E7C (lighter after the peak, like the flowers, so 見頃 and 見頃過ぎ differ for colour-blind viewers too). Lit illumination: gold #E6B333 with a soft gold glow around the pin; an illumination before its start (まもなく) is like 開花前.
- **A grey photo means over**: シーズン外 only. Level 0 (開花前, 青葉, まもなく) keeps its colours: grey read as "finished", not "not yet".
- **Place names** below pins: every pin tries to show its name at every zoom; a name is dropped if it would bump into another pin or name (MapLibre label collision), and the better-ranked pin (Pin choice order) keeps its name. The selected place's name always shows. On desktop, hovering shows a dropped name. An English name longer than 16 characters (`NAME_BREAK_CHARS`, `src/config.ts`) goes on two centred lines, broken at the space that makes the longer line shortest; a tie puts the shorter line on top (`Ryujin / Suspension Bridge`). Japanese names, and names with no space, stay on one line. A group's hover text breaks the name the same way, with "+2" on the end. The map's collision copy of a name gets the same text and line height as the label. A name looks the same in every case; hover and the selected pin add a white pill behind it, nothing else changes.
- **One ring for every pin: 4 px** (`PIN_RING_PX`). The ring sits outside the photo: a wider ring makes the pin bigger, not the photo smaller, confirmed or estimate alike (estimate = usual window, forecast, stale fallback, or last season's illumination dates). The map doesn't distinguish them; **the place page shows whether each feature's status is confirmed or an estimate** (how is still to be designed). Rings are never dashed or faded (a faded 見頃 reads as 咲き始め).
- **Grouped pins:** MapLibre's built-in point clustering (Supercluster) with radius `GROUP_RADIUS_PX` (45, a bit under one 56 px pin width, in `src/config.ts`; phones: see Phone layout). It builds groups from the most zoomed-in level outwards, so zooming out only merges whole groups: a place never moves from one group to another, and no long chains form. Groups change at whole zoom levels. A group pin sits at the middle of its places and shows the best-ranked place's photo and ring (same ranking as Pin choice), a count badge on its edge (the number of places in the group), and the festival dot if any place in it has a festival on. No name below. Hover shows the best place's name and the rest as 「偕楽園 +2」 / "Kairakuen +2". Tapping a group centres on it and zooms to one level past where it splits; it opens no details. No grouping from zoom 17 (`GROUP_MAX_ZOOM` = 16 is the last grouped level).
  - **The selected place never joins a group:** it keeps its own enlarged pin, and the group's count drops by one.
  - The list is unaffected: it still lists each place in the visible area on its own.
- Blue dot (#2563EB, `FESTIVAL_COLOR`) = festival on. Not orange: it vanished against autumn rings.
- **No status text and no kanji on pins** (place names aside).
- Source, age, 分咲き figure and dates go in the list and on the place page.

**Legend (アイコン説明):**

- Desktop: a アイコン説明 / "Legend" button in the map's lower-left corner. Phones: a アイコン説明 tab on the sheet's count line. The legend shows real pins drawn small (about 32 px, same ring), each with its stage name under it; no other text.
- Rows: flowers (開花前 → 咲き始め → 見頃 → 見頃過ぎ), leaves (青葉 → 色づき始め → 見頃 → 見頃過ぎ), illuminations (まもなく, 点灯中), シーズン外 (one pin), festival dot (イベント開催中 / "Festival on"). No group pin: tapping one explains it.
- A row shows only when some place passing the current filters uses it: its pin is at that row's stages, or (festival row) it has a festival on; a pin at シーズン外 counts for the シーズン外 row only. No rows (nothing passes the filters): no アイコン説明 button or tab. A shown row has its whole sequence. It ignores what's on screen, so panning never changes the legend.
- **Phones:** 一覧（Nか所） and アイコン説明 are two tabs on the sheet's count line (no floating button). The last one opened stays underlined, even at peek, and dragging up from peek shows it; a fresh load starts on 一覧. Tapping 一覧 opens the list at full. Tapping アイコン説明 opens the legend at its own height (as tall as its rows, up to half), or at full when the list was full. Tapping the underlined tab while the sheet is above peek lowers it to peek. The legend rests at peek, its own height or full. No legend over a place page (a page replaces the tabs), and no history step: Back never closes it. If the legend loses all its rows while open, the sheet switches to the list at peek.
- **Desktop:** the legend grows out of the button: one rounded card over the map, the rows on top and the アイコン説明 button (where it sat while closed) on its bottom edge; the list stays. **Open when the page loads.** It stays open while you click pins, pan or change filters, and updates as rows come and go. No ×: the button or Esc close it (Esc closes the card before clearing a selection). No history entry, no address.
- No popup on first visit.

**Pages, app name, logo and news:**

- **Pages:** front page `/`, map `/map/`, news `/news/`. A root address carrying `?place=` or a map view (`#zoom/lat/lng`) forwards to `/map/` with them, so old links keep working. The installed app (PWA) opens on `/map/`.
- **Front page** (placeholder; content still to design): a one-line description, a large 「地図で見る」 button to `/map/`, いま見頃, and お知らせ headlines linking to `/news/`. Its tab title and search description say what the site is (placeholder wording for now). The map and news pages keep the name alone.
- **Name:** 季節どき / Season Doki, in Zen Maru Gothic Bold (700) with 0.06em letter spacing; the font is self-hosted and cut down to the name's letters.
- **Logo:** the ensō, one source file (`src/assets/logo.svg`), with rasterised copies in `public/`.
- **Logo link:** on every page the logo (desktop: logo and name) links to the front page.
- **Desktop bar (map):** logo and name at the left; an お知らせ / News button left of the language button.
- **Phones (map):** no name. A round logo button at chip height at the left of the chip row, spoken label トップページ / Home; hidden with the chips while a place page is open.
- **Unread dot:** red, on the お知らせ button or the phone logo button, when the newest post is newer than the last time this browser opened the news page. On a first visit, only if a post is under 30 days old.
- **News page** (`/news/`, its own page; one post per `?post=<id>`): the newest post in full (date, required title, text, uncropped photos with credit, 地図で見る links to `?place=<id>`), then a date + title list; `important: true` turns a headline red. Hand-written posts only, one file per post in `data/announcements/`. A post shows from its date (Japan time; the debug date applies). English falls back to Japanese. Layout details still to design.

**Phone layout** (viewport under 768 px wide, `PHONE_MAX_WIDTH` in `src/config.ts`):

- Map pins are 46 px (`PHONE_PIN`; desktop `PIN`, 56; both ring included), and grouping uses `PHONE_GROUP_RADIUS_PX` (37, the same share of the pin as desktop's 45 of 56). Badges and names keep their desktop size; list rows keep the desktop pin.
- The list and place page sit in a bottom sheet over a full-screen map, not a side panel. No title bar; the filter chips float over the top of the map. No zoom buttons (pinch). The OSM credit stays visible above the sheet.
- Resting heights: peek (grab bar + count line), half (~50%), full (up to just below the chips). The list uses only peek and full (a half list has to be pulled to full to browse anyway); a place page uses all three; the legend uses peek, its own height (up to half) and full. The whole sheet drags; at full the content scrolls, and pulling down from its top lowers the sheet. Starts at peek; a `?place=` link starts at half.
- The list's visible area is the whole map screen, whatever the sheet's height.
- Opening a place (pin or row) raises the sheet to half. If the pin is under the sheet or within `PAN_MARGIN_PX` (80) of the uncovered area's edges, the map pans (no zoom change) to put it in the middle of the uncovered area. Same when switching places.
- At peek, a place page shows only its header (name and 本日休園 pill), whatever is in season.
- While a page is open the chips are hidden, and the page's name row has icon buttons at its ends: × (閉じる) on the right always, which closes to peek and keeps the tab the page was opened from (back to the map), and ← on the left when the page was opened while the sheet was above peek (from the full list, or the legend at its height or full). ← returns to that tab at that height; its spoken label says where (一覧に戻る / アイコン説明に戻る). A page opened from peek (a pin or a link) shows only ×. A map tap also closes to peek. Back and Esc return to the earlier tab and height, except that a page lowered to peek closes to peek.
- The tab row has the same × (閉じる) at its right end whenever the sheet is above peek, in the same spot as a place page's: it lowers the sheet to peek.
- "Centre on" (group tap, shared link) means the middle of the uncovered area.
- No hover on touch: dropped names and group hover text don't show.
- Sheet height is not kept in the address or history.

**Details settled in `status.ts`** (2026-11-25; change here first if any is wrong):

- "The following month" after a usual window = 30 days (`SEASON_TAIL_DAYS`); "first third of a month after" = 10 days.
- A forecast row's `date` is the day it applies to; "newer than the last report" compares that date. Future-dated rows don't count yet.
- Clock badge (not drawn for now) on a planting: the latest report is `official` and fresh or aging, below 見頃, and a forecast row with a `source_id` puts 見頃 within 5 days. No forecast rows → no badge.
- An unannounced illumination edition borrows last season's dates one year on (an estimate). Festivals don't: no dates → no festival dot.
- The pin under the filters is the best-ranked feature matching both, by the normal ranking (`pinForFilter`). At the defaults that's the normal pin.

**Language:** the app starts in the language the visitor last chose with the toggle (saved in the browser), else Japanese when the device's first language is Japanese, else English (`initialLang` in `src/i18n.ts`). Not in the address: a shared link opens in the reader's language. `<html lang>` and the tab title follow the current language.

**Debug mode:** keep the prototype's date override in dev builds (date picker, ±1/±7 days, season presets, season offset, simulated scraper outage). It's how R checks behaviour across the year. Don't ship it enabled in production. The GitHub Pages test site also has a debug copy at `/debug/` (map at `/debug/map/`; `VITE_DEBUG=true`); production builds never set that flag.

## Source and legal rules (do not break these)

- **Official pages first** (Status sources tab). Watcher fetches politely: on its cadence (see Check cadence), user agent `KisetsuDoki/1.0` (R, 2026-12-01: name only, no contact), respect robots.txt, one request at a time per site.
- **The watcher checks only `sources.yaml`.** `official_urls` and `official_url` are visitor links and are never fetched. `vetted` (`yes` / `partly` / `no`: whether R has confirmed the page carries everything the source lists) is R's record and doesn't change what's checked. `fetch: browser` makes the watcher use a headless browser for a page built by JavaScript (ひたち海浜公園).
- **X:** official API only (pay-per-use). **No scraping.** Store post ID, time and derived level only.
- **Instagram:** only the Graph API Business Discovery endpoint, once R confirms it returns caption and timestamp. **No scraping.**
- **Never use Google Maps / Places photos or reviews, or Gemini's Maps grounding,** to judge bloom stage or to fill our data. The Maps Platform terms ban extracting content or creating content from it.
- **A status row needs a new dated update** from the source (a new post, a new 撮影日, changed wording). An unchanged page is not a re-confirmation, so the status ages. A page that returns 404, redirects or comes back empty is flagged in the watcher PR; R finds the new URL.
- **Index sources:** a source may be marked `index: true` when its URL lists the pages that carry the status: a season index (one page per year, updated in place, e.g. 土浦's tulip pages) or a blog-style news list (one post per update, e.g. 弘道館). The index page itself is never read by the LLM; a top page that also shows the status gets a second, non-index source with the same URL. The watcher reads each new link in the index's main content that stays on the same site (no keyword filter: an unrelated post gives no findings), at most 10 per run in page order; any more are marked seen unread and flagged (likely a redesign). It also re-reads the last followed page that gave findings whenever its text changes, which catches a season page updated in place. A source's first run reads nothing and marks every link seen. A post that fails to load is retried on later runs; after 3 failed runs it's marked seen and flagged.
- **Check cadence:** the watcher runs twice a day (~7:00 and ~18:00 JST). A planting's sources are checked on every run from the day its season starts (the start of 開花前) until the season ends, past peak included. A festival or illumination edition that isn't announced is checked weekly from 90 days before its expected start (the last edition with dates, one year on), then on every run from 30 days before until it's announced. An announced edition is checked weekly until it ends, and a cancelled one not at all. Once the last edition in the data has ended, the next is assumed (unannounced, expected one year after the last start), so no empty placeholder editions are needed. A festival with no dated edition at all expects its start at the start of its plantings' season. "Weekly" = 7 days since the source's last check, kept in `watcher/state.json`. Outside these windows a source isn't checked.
- **Flags:** a page that fails to load (404, redirect, empty, blocked, certificate error) is flagged on the run it happens. A planting with a source is flagged on every run while its shown status is an estimate (no confirmed report yet this season, or the last one stale), from its usual 咲き始め start (window start − `starting_days`) to the end of its usual window. This catches a source that loads fine but no longer shows the status where it's read. Nothing dismisses it: after checking by hand, R enters what the page shows as an `admin` row (e.g. 開花前), which clears it until that row goes stale too. A planting with **no source** is flagged the same way over the same span, marked as having no source (ソースなし：例年の見頃で表示中), so R knows its status is the usual window and can check it another way (a visit, social media) and enter an `admin` row, which clears it the same way.
- **Flag kinds** (by what R does about it; the digest shows them in this order): **data problem** (data/ already fails check-data, so nothing can be proposed; a proposal couldn't be written into its file: fix data/), **check the reading** (the model was unsure, a quote isn't on the page, a date check fired, a report dated before its season, a proposal that fails or warns in check-data, e.g. never backwards: compare the page with the proposal and the earlier rows), **page broken** (fails to load, a post unreadable in 3 runs, a burst of new links: find the new URL), **no status** (the planting flag, with or without a source: check by hand, enter an `admin` row), **watcher fault** (LLM call failed, an answer in the wrong format, a source that covers nothing). A watcher fault shows only once the same fault has happened on 3 runs in a row (one Gemini 503 fixes itself next run). Every flag carries its kind, set where it's raised.
- **Aggregators** (Weathernews, Walkerplus, Jorudan, るるぶ, いこーよ) are for checking our data only. Never scrape or republish them.
- **Photos:** only ones R owns or has permission for, each with a license (and a credit unless it's R's own, `license: "own"`). Instagram/X posts may be shown only through official embeds.

## Phase 1: first tasks

1. **Done 2026-11-25.** Scaffold the repo (Vite + React + TS, ESLint/Prettier, Vitest). Cloudflare Pages settings are in `README.md`; connecting the repo in the dashboard is R's step.
2. **Done 2026-11-25** (see `reference/staging/import-report.md`). `scripts/import-sheet.py`: turn `reference/staging/draft-list-clean.xlsx` into `data/places/ibaraki/<municipality>/*.yaml` (25 places, with closures), `festivals/ibaraki/*.yaml`, `sources.yaml`. Mark converted windows `provisional: true`. Skip sources with no URL (koga-kanko-momo, mito-kanko-sakura) until one is found. Report anything that didn't map cleanly instead of guessing.
3. **Done 2026-11-25.** `scripts/build-data.ts` validates `data/` against the zod schema in `src/lib/schema.ts` (strict: unknown fields fail) and cross-checks IDs, references, folders and date ranges; any problem fails the build. Writes `public/data/places.json` without `PRIVATE_KEYS`. `npm run check-data` validates only; `npm run dev` rebuilds on every change in `data/`. Tests in `scripts/build-data.test.ts`.
4. **Done 2026-11-25.** `src/lib/status.ts` (with `src/lib/dates.ts`): stage, freshness, illumination, closures, pin, filter and page-order rules as pure functions of `today`, each returning a `why` for debug mode. Tests in `src/lib/status.test.ts`, including real-date fixtures.
5. Map screen with the places, ring pins, filters, list and place page, using placeholder images until real photos exist.

Later phases (status pipeline, polish, launch) are in `reference/plan.md`.

## Keeping complexity down

- Build only for cases a real place needs now. If a rule can't be explained in one sentence, it's too complex for v1: push back and ask R.
- Prefer data over logic: expand patterns into explicit date lists at data-entry or build time; the app only checks lists.
- Each decision (pin choice, visibility, closures) lives in one pure function with a written precedence order. No second place nudges the result.
- Every bug found on a real date becomes a test fixture ("on 2027-04-16, hitachi-kaihin pin = ネモフィラ").
- In debug mode, each pin and status can show why it was chosen.
- When unsure, show less: no guessed values, and invalid data fails the build.
- A value used in more than one place is defined once (a CSS variable, or a constant in `src/config.ts`) and used by name. A value that only works because it lines up with another (spacing that aligns two rows, a position under a bar) is written in terms of that one, never as a number measured to match. If that isn't possible, a comment says what it's matched to.

## Working style

- R prefers **direct, precise answers** and honest evaluation. Say plainly when something is a bad idea.
- R knows programming in general and version control, but is new to web development (only a small static site before). Skip explaining git or basic programming; do explain web-specific tools, terms and conventions (build steps, npm, bundlers, service workers, CORS, caching…) briefly, in plain terms, the first time they come up.
- Ask before: adding paid services, changing the bloom scale or schema, renaming IDs, or adding any new data source.
- When data is uncertain, leave the field empty and list it for R. **Never invent dates, hours, fees or coordinates.**
- UI strings in both Japanese and English from the start (starting language: see Language).
- Keep commits small and described. Don't commit API keys (use Cloudflare/GitHub secrets).
