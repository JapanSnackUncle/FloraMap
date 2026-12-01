# Ibaraki Flora Map — Immediate, Short, Long-term plan

Started Nov 24, 2026 · @R · reorganised Nov 25, 2026

This is the planning document: goals, roadmap, the reasoning behind decisions, operations, and what's deferred. **The rules themselves (stage scale, visibility, freshness limits, pin ranking, closures, schema, source rules) live in `CLAUDE.md`**, which wins wherever the two disagree. When a decision here becomes a rule, move it to CLAUDE.md and leave only the why here.

## Goal

v1 is a working app in place for the **2027 plum season (late January to February)**, with **spring (cherry, nemophila and azalea, late March to May)** as the real test.

The focus is the plants: bloom status decides whether a place is worth visiting. Festival status is secondary but important: it decides how the visit will go (fees, parking, crowds, light-ups). Illuminations fill December–January, when nothing blooms.

The edge over listing sites is the live status and a map that's pleasant to use, not the listings.

## Scope

v1 has to work with zero users and fit around a day job. Everything deferred depends on users or partners that don't exist yet, or saves time only at a scale that doesn't exist yet.

**In v1**

- **Ibaraki only, 24 hand-picked places** (32 more are listed in the retired staging sheet with `in_v1: no`): the ones with official status updates, plus the rest showing their usual bloom window.
- **Bloom stages and event dates, semi-automatic:** a script checks the official pages each day, reads changed ones with an LLM and proposes status rows and date changes in a pull request; R approves before anything is published (changed 29 Nov, A1).
- **Festivals and illuminations entered by hand:** festivals for February–May 2027, about 5 illuminations for 2026–27 (park, garden or natural-site light shows only; see 6.15).
- **Web app (installable PWA):** map with ring pins, festival badge, filters, a list, a place page, and a freshness label ("公式 · 2日前" / "例年"), service worker
- **Photos:** R's own, the prefecture's photo library (いばらきフォトダウンロード, terms to check), park photos used with permission, and hand-picked Instagram embeds.
- **Japanese and English.**

**Deferred to v2+**

User reports and accounts, push notifications, a forecasting model, an AI auto-repair agent for the watcher, native apps, a park admin page, monetization, other prefectures, route planning, general events (markets and other non-seasonal events).

## Why the rules are the way they are

**Five stage levels.** Most sources only use three words (咲き始め / 見頃 / 見頃後半), so more in-bloom levels couldn't be filled reliably; five read without a legend; the 見頃 boundary matches how parks and JMA define it (7分, about 80% open). The number of levels is the costly thing to change later, so it's fixed.

**Leaves (i.e. autumn leaves) share the levels and ring colors.** As with flowers, the ring shows the stage, the photo shows red or yellow leaves. Kochia is two species: `kochia-green` (summer, bloom labels) and `kochia-red` (October, leaf labels). Roses get two windows (spring, autumn).

**Short lead window (14 days).** Showing まもなく months ahead fills the map with grey pins that say nothing. Per-flower lead values can come later if one setting proves wrong.

**No countdowns for flora; countdowns for illuminations.** Bloom start dates move year to year, so a countdown would be a guess presented as a fact. Illumination dates are announced and fixed, so a countdown is honest once they are.

**Freshness limits by stage.** まもなく changes slowly; 咲き始め moves fast toward peak; peaks last about 1–10 days; past peak falls off quickly. Per-species overrides (roses longer, cherry shorter) can come later.

**One ring width; confirmed vs estimate on the place page** (changed 26 Nov). At first estimates had a thin ring (dashed was noisy at pin size; faded is ruled out because a faded 見頃 reads as 咲き始め). In use the two widths didn't read as a meaning on the map, and pins of two sizes looked uneven, so every ring is now 3 px and the place page says whether each status is confirmed or an estimate. Cost: the map alone no longer shows which pins are backed by a report.

**Illuminations outrank a flower at peak** (changed 25 Nov) during their run: after dark, the light-up is the reason to go.

**Closures belong to the venue, with no rule engine.** A closed park closes its flowers and its lights alike, so one closures block per place. Patterns like 祝日なら翌日 or "2月第1火曜〜金曜" are written out as dates when each season's leaflet is entered, because a runtime rule engine is where silent bugs live. A helper script may suggest the dates from a Japanese holiday library; a person checks them before saving. Upkeep: re-read each venue's leaflet when it's published (about 5–6 venues, roughly 15 minutes a season).

**Featured-species tie-break in v1.** It may never be used, but the logic is cheap to add now and awkward to retrofit into ranking tests later. Candidates: コキア紅葉 and ネモフィラ at ひたち海浜公園.

**Append-only status log.** It becomes the record of actual peak dates, which is the raw material for a forecasting model in v2. Split by year (`statuses/2027.csv`) only if it grows large.

## Operations

**Daily routine in season (target: under ~15 minutes).**

- One **morning digest** rather than an alert per place: the watcher PR's description (A6).
- **Triggers:** a planting whose shown status is an estimate (no report yet this season, or the last one stale) from its usual 咲き始め start to the end of its usual window (merged 2026-12-01 from "stale while in season", "no update for 3 weeks" and "no report by the usual 咲き始め start"; see A8-11); a page that fails to load; the watcher sees a source page change; a closures block is past its `valid_until`.
- **Each entry shows:** place and flower, last stage and 分咲き figure, days since, source link, and why it's flagged (e.g. "筑波山梅林: no update for 6 days, usually at peak now").
- **R's action:** review the watcher PR (merge, edit a row, or drop it); for flagged places, check the source or the park's social media and add a row if there's a new report. An unchanged page is not a new report, so no same-level row for it (changed 29 Nov, A1); R's own visit can still be an `admin` row.

**Status dates.** Use the source's own "as of" date, else its publish date, else the watcher's fetch date, and record which.

## Sources and platforms

Official pages stay the main source; social accounts only through official APIs. (The binding rules are in CLAUDE.md.)

- **X:** pay-per-use API ($0.005 per post read; roughly ¥700–2,500 a month at peak for 30–50 accounts, near zero off-season). Before applying, read the Developer Agreement clause on "tracking, alerting, or monitoring" and describe the use case to match.
- **Instagram:** Graph API Business Discovery reads public posts of Business/Creator accounts. Still to confirm it returns caption and timestamp (test one park account in the Graph API Explorer). Needs our own professional account, a Facebook Page and Meta app review.
- **Open question:** whether storing anything from X/Instagram is needed at all. The use would be reading posts and photos to judge stage; only the derived level would be kept.
- **Photo-based stage estimates** (a vision model reading a photo) only on photos we own or are sent: local reporters, later a park admin page. These are stored as `admin` status rows, as are R's own observations. I don't see why a vision model can't be used on a photo that R manually pulls from social media. Essentially, it's the same as R making a judgment based on the photo, which seems legal.
- **Why not Google Maps photos:** no dates on them, and the Maps Platform terms ban extracting or creating content from them.

## Roadmap

About 9 weeks of build before the plum-season soft launch. Week 1 started 24 Nov 2026. Phases 1–4 overlap; spring is the real test.

### Phase 0 – Decisions

- [x] Bloom stage scale, data schema, freshness rules, pin ranking, closures, illuminations (all in CLAUDE.md).
- [x] Repo: https://github.com/JapanSnackUncle/FloraMap (private; set up 25 Nov).
- [x] Working name and domain.

### Phase 1 – Data and core app

The numbered items are CLAUDE.md's "Phase 1: first tasks".

- [x] Place list: 25 v1 places with coordinates, hours, fees, parking (staging sheet).
- [x] Plantings with usual windows from official pages, marked provisional.
- [x] Status sources for the official places.
- [x] Festival editions for February–May 2027, plus 2026–27 illuminations.
- [x] Work through `reference/staging/import-report.md` in the YAML (source coverage, missing URLs and dates). Remaining items wait on announcements or the season.
- [x] Photos: read the prefecture library's terms, inventory R's own shots
- [x] 1. Scaffold: Vite + React + TS, ESLint/Prettier, Vitest (25 Nov).
- [x] 2. Import the sheet to YAML, including structured closures (25 Nov). The sheet is retired; `data/` is the master copy.
- [x] 3. `build-data.ts`: validation, private fields stripped, `places.json` (25 Nov).
- [x] 4. `status.ts`: stage, freshness, illumination, closures and pin rules, with tests (25 Nov).
- [x] 5. Map screen with the places, ring pins, filters, list and place page, using placeholder images.
  - [x] 5.1 Map shell: MapLibre with the local Ibaraki basemap, Japanese labels, OpenStreetMap credit (25 Nov). The view is kept in the address bar (#zoom/lat/lng).
  - [x] 5.2 Plain markers: one dot per place at its coordinates, name on hover (25 Nov). The hover label also shows municipality and coordinates, for checking pins.
  - [x] 5.3 Status wiring and a basic debug bar: date picker, ±1/±7 days, season presets, each place's pin and `why` (25 Nov). The debug date is kept in the address bar (`?date=2027-04-16`); the bar is left out of production builds. Season offset and simulated scraper outage wait until there are real status rows to shift.
  - [x] 5.4 Ring pins: placeholder photo, stage colour, 咲き始め fill, full vs thin ring, gold lit, festival dot, clock badge (25 Nov). HTML markers; all places shown until the filters in 5.5.
  - [x] 5.5 Filters: the five chips, シーズン中 by default (25 Nov). A notice with a すべて表示 button shows when nothing matches.
  - [x] 5.6 List: visible places with stage, source and age, 分咲き, dates, 本日休園, festival tags.
  - [x] 5.7 Place page: features in page order, hours, fees, parking, closures, festivals, links; back; empty-map tap clears.
  - [x] 5.8 Names on the map by zoom with collision. Also when multiple pins overlap excessively on the map, group into a single pin (showing the marquee Place) with an indicator on the edge of the pin with the number of pins in the group. Clicking the pin will zoom in the map without popping up details.
    - Decided 26 Nov (grill-me; rules in CLAUDE.md, Map UI). Why: the threshold is one pin width (54 px; first set to 40, which left split pins three-quarters overlapped), so pins merge once they cover each other by about half and split when they only touch; it's one constant so it can be tuned. The selected place breaks out of its group because opening a place never moves the map, so its pin must stay visible. Names have no zoom floor: one collision rule with rank priority already thins them when zoomed out. The festival dot shows on a group so you know to zoom in; the clock badge doesn't, because it belongs to one planting's forecast. Tapping zooms only to the split level, so each tap goes one step deeper. The group hover says "+N件" so it's clear a click zooms in instead of opening the shown place.
    - Build notes: MapLibre GeoJSON clustering and a symbol layer for names; ring pins stay HTML markers, and each point reserves its pin's area so names avoid pins. The closest pair (平和通り / 日立シビックセンター, 170 m) splits around zoom 15, hence no grouping above 16. No split animation in v1.
    - 27 Nov: grouping switched from our own greedy rule (best pin takes everything within 54 px of itself) to MapLibre's built-in clustering. The greedy rule let a place jump groups when zooming (弘道館 left 偕楽園 for ひたち海浜公園, a 2-2 split); chaining overlapping pins was rejected because a dense area (Tokyo) would merge into one huge group. MapLibre builds groups from the zoomed-in level outwards, so groups only merge. Cost: groups change at whole zoom levels only, so just below a level they can be up to twice as spread out as needed. R then lowered the radius from 54 to 45: pins may overlap slightly, but groups don't form as early at quarter and half zoom steps, which looked jarring.
  - [x] 5.9 Phone pass: Not side-by-side, list and place page below like Google Maps and https://platinumaps.jp/d/kyoto-smart-navi
    - Decided 26 Nov (grill-me; rules in CLAUDE.md, Phone layout). Why: three heights cover "looking at the map" (peek), "browsing the list near here" (half) and "reading" (full) without a toggle. The whole sheet drags because that's what phone users try first; handle-only feels broken. The title bar goes because title + chips took 96 px of a 667 px iPhone SE screen. The list counts the whole map screen so it doesn't reshuffle on every drag, and still works at full height when the map is hidden. Phones break "opening never moves the map": on a phone the half sheet would cover a pin tapped in the lower half, so the map pans like Google Maps, but only when the pin is covered or near an edge, so a clearly visible pin doesn't jump. Desktop keeps the old rule (Google Maps desktop doesn't move either). Start at peek: map first. Closing returns to the earlier height so browsing pin by pin from peek doesn't mean dragging down after each place.
    - Build notes: phone breakpoint 768 px, so a phone held sideways (~844 px) keeps the side panel. Centring and panning use MapLibre's `padding` equal to the sheet's height. A `?place=` link opens at half, centred in the uncovered area at about zoom 12. The debug bar folds into a small toggle on phones. Not yet decided: where the language switch ends up (5.10; for now at the end of the chip row).
    - Changed 26 Nov, after using it: the list no longer rests at half (to browse it you pull it to full anyway; a place page at half is still useful, since the map shows above it). A page lowered to peek now closes to the list at peek, not to the list's earlier height: lowering it says "I'm looking at the map", so a full list popping up got in the way. Considered and not built yet: keeping the list's scroll position across opening a place (it resets to the top).
    - Also 26 Nov: the page header has room for two buttons, so a page opened from the list shows both 一覧に戻る (left) and 閉じる (right), and the user picks list or map instead of the app guessing; from a pin there's no list to go back to, so only 閉じる. The full list gets 閉じる too (on the count line's row, not a row of its own), since it hides the map and there was no obvious way back to it except dragging. A map tap on an open page now closes to peek: tapping the map means "I'm looking at the map", the same reason as lowering the page.
  - [x] 5.10 English/Japanese language switcher. 
    - 2026-11-29 (rule in CLAUDE.md, "Language"): the app starts in the device's language (Japanese first → Japanese, else English) instead of always Japanese; the toggle's choice is remembered in the browser; `<html lang>` and the tab title follow. Why: an English-speaking visitor otherwise had to switch on every visit, and screen readers read English mode with Japanese rules. Not in shared links on purpose: the person opening a link is better served by their own device's language than the sender's.
- [x] 6. Other to-do items regarding the core app
  - [x] 6.1 List order logic. Ending soon sinks to bottom for everything, which makes sense for blooms. But for fixed events like illuminations, ending soon is a reason to go now. Also, the order does not care about confirmed events vs projections. 11/26: it seems like active illuminations are always on top now, no matter what. 
    - Decided 28 Nov (rule in CLAUDE.md, "Pin choice per place"). The list keeps sharing one order with pin choice, group pins and name collisions, so the list's top row and the map always agree. Reasoning: a visitor wants "worth going now, and can I trust it", so stage comes first and confirmed beats estimate within a stage. A lit illumination is the night-time 見頃, so it shares that tier; in late February a mid-run illumination shouldn't outrank 偕楽園's confirmed ume. End dates were dropped from the order both ways: for blooms they're guesses from the usual window, and for illuminations "ends soon" is better said by a label than by position. Freshness uses the fresh/aging buckets, not exact age (1 vs 2 days means nothing to a visitor); illuminations get no reports, so announced dates count as fresh. A planting with a report beats an illumination on a tie: someone checked the flowers, the illumination is just on schedule (otherwise ID decides, e.g. kairakuen-illumination over kairakuen-momiji only because i < m). Kept: 咲き始め higher % (real report data, matches the ring) and まもなく sooner start ("next up" beats alphabetical).
    - Accepted: while statuses.csv is empty, every announced lit illumination lists above every estimated 見頃, which is the effect noticed on 11/26. It fixes itself as reports come in.
    - Parked: a 終了間近 tag on lit illuminations with announced dates in their last 3 (or 7) days, list and place page only. A popularity/fame tie-break for the 名所 (schema change; ties fall to ID until then).
  - [x] 6.2 Map icon legend (pin borders, coming soon, event happening, etc)
    - 28 Nov: pin look settled first, in the photo tool's Pins tab: まもなく keeps its photo in colour (grey read as finished), 咲き始め a deeper pink #E0457B (the pale pink arc was hard to see), 4 px ring that grows the pin, lit gold #E6B333 with a glow, blue festival dot (orange vanished against autumn rings), paler leaf 見頃過ぎ, clock badge not drawn for now.
    - 28 Nov, legend grilled; rules in CLAUDE.md ("Legend"). Why:
      - 凡例 is the standard word on Japanese maps (地理院地図, hazard maps). (Replaced by アイコン説明 on 30 Nov, see 7.3.) Bottom-left because bottom-right has MapLibre's ⓘ credit, and that corner already rides above the phone sheet.
      - Rows show only when in use: the leaves row would be useless ~10 months a year, and in April there's no gold or festival to explain. Judged on the filter, not the screen, so it doesn't change while panning. Whole sequences, because the order is what explains the colours.
      - Labels only: R's call, smallest; the place page carries the detail.
      - Phones: fit to content up to half, so the map stays visible beside the key.
      - Desktop: a card, open on load, so newcomers see it without a click; it stays open while using the map so pins can be compared with it. Not in history: with places opening and closing under it, Back would sometimes close a place and sometimes the card.
    - 28 Nov, after a first look: group pin dropped from the legend (tapping one explains it); desktop card now grows out of the button, its title row gone (278 × 229 px on 11/28 at 1280 × 800); phones lower the sheet with the legend still in it before the list appears.
    - 28 Nov, phones: the floating 凡例 button replaced by tabs on the sheet's count line (一覧 | 凡例), rules in CLAUDE.md. Why: the button sat over pins and repeated 凡例 with the sheet's header; a tab is always visible at peek; no history step because sheet heights aren't in the history either. Dropped: the legend over a place page (a page replaces the tabs; it names every stage in words anyway). × or a map tap always goes to peek; ← and Back return to the tab and height the page was opened from. The last tab stays underlined at peek, and dragging up shows it.
    - Next: R looks at the card's size on desktop and decides what to do after (e.g. whether to pad the opening view so 古河公方公園 and the southwest don't start under it).
    - Parked: a popup on first visit; a row for "no recent info"; an always-on desktop legend that collapses (considered, replaced by the card open on load).
    - ~~Open: what "no recent info" looks like on the map.~~ Dropped 2026-12-01 with the state itself (see A8-11).
  - [x] 6.3 Small visual issue: when de-selecting a pin, the pin's text and text background disappear, and then the text reappears if nothing is colliding with it. But I would like this the other way: disappear the background, but not the text, and then if the text is colliding with something, disappear the text. Small visual change but it makes it more smooth.
  - [x] 6.4 moved to places/plantings todo section
  - [x] 6.5 title above current happenings section (26 Nov: シーズン中, larger than the other section headings)
  - [x] 6.6 confirmed/estimate plantings indicator: moved to status pipeline
  - [x] 6.7 Make the map change language too when the language is switched
  - [x] 6.8 Make loading faster tabled to phase 2
  - [x] 6.9 Single top bar for desktop for title, filters, language
  - [x] 6.10 Aesthetic polishes. Curved edges, subtle drop shadows (Google / Apple Maps as reference)
    - Done 2026-11-28: shadows instead of border lines (`--shadow-edge`, `--shadow-float`), rounded map controls, pink-tint selected chip, inset list dividers, hover/focus states, softer phone sheet.
    - Parked: a floating side panel (Apple Maps style); it would change what "visible map area" means for the list.
    - Second pass 28 Nov: no stage tag on シーズン外 rows (the heading says it), secondary text 11→12 px and status lines 13→14 px, app name at the left of the desktop bar, opening view fitted to the places instead of all of Ibaraki (`START_BOUNDS`), photo arrows 28 px and see-through. Links and practical info moved to the status pipeline.
    - Third pass 28 Nov: stage tags tinted (pale stage colour, dark text: white on 咲き始め pink and 点灯中 gold was hard to read). Count line 「一覧（Nか所）」 / "List (N places)" without the total, which only changed with the filter; か所 instead of 件 because these are places, not search hits (group hover is just "+2" in both languages: the group pin makes the meaning clear there).
  - [x] 6.11 Photo tool: Species tab for species close-ups (`pin_photo` file, license, credit, `crop` circle).
    - Decided 27 Nov (grill-me; rules in CLAUDE.md, Photos). Why: cropping by typing `{ x, y, size }` and rebuilding is guesswork; a circle on the photo shows exactly what the round pin shows. Files are found by name (`<species id>.jpg`), checked by the build, so a hand edit can't point nemophila at tulip.jpg, and the tool needs no file picker. The previews show real-size pins (54 px, 44 px phone) in every stage, because a close-up that reads well large can turn to mush at 44 px or once greyed for まもなく.
    - Parked: planting `pin_photo` overrides in the tool (none exist yet; add when 河津桜 or 八重桜 needs one).
  - [x] 6.12 Clock icon: put the hands in the outer circle, no inner circle
  - [x] 6.13 specs for links that appear on place details: moved to status pipeline
  - [x] 6.14 adjust pin english name aesthetics. 1 line? 2 lines?
    - Decided 2026-11-28 (rule in CLAUDE.md, "Place names"): English names over 16 characters break at a space onto two lines; Japanese stays one line.
    - Why: the old one-line rule existed because MapLibre and the HTML label wrapped differently. Choosing the break in code and giving both the same text removes that, and long English names (up to 28 characters, over 3 pin widths) lost too many collisions on one line. A character count over pixel width because it's deterministic and testable. Shorter line on top so the name widens away from the pin, like its taper.
    - Parked: hand-marked breaks for Japanese names (a schema change), if a real name such as 日立シビックセンター新都市広場 looks bad.
  - [x] 6.15 Specs that nail down what is a standalone illumination (gets its own "planting"), and what illuminations are merely attached to events (e.g. 花貫渓谷 紅葉ライトアップ). Also the scope of what illuminations to put. The Hitachi Civic Center illumination has no relation to plants or nature. かわちイルミネーション2026 and 第15回 光がつくる“Art”水郷桜イルミネーション are in parks. もみじ谷　ライトアップ is in an actual place where people go for regular 紅葉 viewing.
    - Decided 2026-11-28 (rules in CLAUDE.md, "What counts as an illumination" and "Illumination scope"): an illumination is a light show whose run outlasts the plants it lights, judged per event; a light-up that ends with its plants is a festival. Only park, garden or natural-site illuminations.
    - Why: a light-up of plants as an illumination outranks its own planting, so 偕楽園 showed a gold pin whatever the leaves were doing, and its dates move with the colouring, so a countdown would be a guess. As a festival it gets the event dot and the planting keeps the stage ring. Judging the whole event keeps one branded event as one thing (Moonlight Rose Garden's rose part and LED part aren't split). City displays fall outside a map of seasonal nature.
    - Changes: もみじ谷 ライトアップ → festival `kairakuen-momiji-lightup`; place `hitachi-civic` removed; Flower Park's gap between parts (11/24–27) was already in its closures, so no logic change.
  - [x] 6.15 6.16 Bug: on reload, the list starts full and automatically gets pulled down, so we see a brief animation. start with list at peek
- [x] Debug date bar in dev builds, showing why each pin was chosen (done early, in 5.3).
- [x] Self-host the map's label fonts and icons (2026-11-29: `public/basemap/`, see README.md).
- [x] Make loading faster
	- [x] **Start the map without waiting for `places.json`.** Load both at once. This saves roughly 300–400 ms on every visit. It's a small change.
    - [x] **Fetch hints in `index.html`.** Done 2026-11-29 (`preloadHints` in `vite.config.ts`, builds only): MapLibre's worker script and the opening view's two label fonts now download alongside the app's JavaScript. Measured first: on the test site the worker started only after the JavaScript had run, and the fonts only after the first tiles. Not done: `places.json` (about 0.1 s later than it could start; cheap to add the same way). A "preconnect" for the R2 tiles subdomain may help once it exists (Phase 4).
- [x] 7.1 Bug: either cannot pinch zoom while one finger is on a pin, or the zoom will only go one zoom level down/up and sto
    - Fixed 2026-11-30: `drawPin` replaced each pin's inner HTML on every regroup, so the element under a finger left the page and its touch events stopped reaching MapLibre. Pins are now built once and updated in place (optional parts hidden, not removed).
- [x] 7.2 top-right X on sheet is not spaced well vertically
    - Fixed 2026-11-30: × and ← were text characters, drawn in Hiragino on iPhones and Yu Gothic on Windows, which place them at different heights. Now SVG icons (`src/components/Icons.tsx`), centred by shape.
- [x] 7.3 My wife says 凡例 is not common knowledge. use アイコン説明 instead of 凡例
    - Done 2026-11-30: the button, the phone tab and ←'s spoken label (アイコン説明に戻る). Why: 凡例 is map jargon; アイコン説明 says what it holds. English stays "Legend".
- [x] 7.4 CSS clean-up: ffffff is defined for bg color in multiple places. would it make since to define it fewer times?
    - Done 2026-11-30: `--surface` for the nine panel and card backgrounds. Name halos, photo credits, badge borders, the pin ring track, the basemap and the photo tool stay `#fff`: white against the map or a photo is a different decision from the panel colour.
- [x] 7.5 Filters: Use chips that pull down. "stage filter" - the one present but move illustrations to "feature filter". "Feature filter" - filter by species / illumination. Add terms to glossary, update if need be. 
    - Filter rules: each drop down disables options that would show no places given the other filter, with different disable behavior (stage: grey out; feature: hide). Edge cases: if a date change leaves the current combo empty, keep the selection and show the empty-map notice with a button to loosen the stage and keep the feature.
    - Put an X on each chip that isn't at default (stage filter: シーズン中; feature filter: all)
    - Decided 2026-11-30 (grill-me; rule in CLAUDE.md, "Filters"): a stage chip (シーズン中, 見頃のみ, 開催中のイベント, すべての時期) and a feature chip (すべての種類, species in rolling-year order, イルミネーション last); a place passes when one feature matches both, and that feature fronts the pin.
    - Why two chips: the old row mixed "how far along" with "what kind of thing" (イルミネーション), and a species filter needs a menu anyway.
    - Why 開催中のイベント is on the stage chip: it's about now, and it can then combine with a species (梅 + 開催中のイベント = where a 梅まつり is on), the most likely use. All festivals list `planting_ids`, so it's a property of a planting and the same-feature rule holds. Briefly dropped, kept because many visitors plan around festivals.
    - Why both filters must match the same feature: at ひたち海浜公園, 見頃のみ + ネモフィラ shouldn't pass because スイセン is at 見頃 and ネモフィラ merely exists.
    - Why greying and hiding count all places, not the visible area: panning would change the menus (same reason as the legend).
    - Why grey stage options but hide feature options: four fixed stage options shouldn't jump around; up to 20 species should shrink to what's there. Species with no planting (芝桜, 藤, ボタン, ハマナス, イチョウ) never show.
    - Why a greyed ×: × picks the default, so it follows that option. Keeps an empty map unreachable through the chips.
    - Why no 点灯中: it would only ever match illuminations; イルミネーション + シーズン中 already covers it. 見頃のみ stays plantings only.
    - Why kochia stays two species: users think green = summer, red = autumn, and merging them would be an ad-hoc grouping.
    - Why no counts: a prefecture-wide count would disagree with the list's on-screen 一覧（Nか所）.
    - Why a shared link resets both chips to their loosest: simpler than working out which one to loosen.
    - Not built: a new notice for a date change that empties the current combination (debug, or the app left open past midnight). The existing 該当なし notice with its すべての時期 button stays as it is.
    - Renamed 2026-11-30: the stage chip's すべて表示 → すべての時期 / "Any time". Why: next to すべての種類, "show all" read as a second "all" with no clear difference; すべての時期 pairs with it and says what it adds (every time of year, シーズン外 included).
    - Parked: species photos in the feature menu rows (illumination would need a drawn icon); multi-select.
    - Built 2026-11-30: `passesFilters` / `pinForFilters` / `filterMenus` / `speciesOrder` in `status.ts` (tested), `FilterBar.tsx` (two chips, menus `position: fixed` so the sideways-scrolling bar doesn't clip them). Note: festivals' `planting_ids` is optional in the schema; a festival without it would show its dot but never pass 開催中のイベント. All 19 have it today.

### Phase 2 – Status pipeline and place page details

Two tracks. **A** (the pipeline) is the critical path: real status rows have to be flowing before plum season. **B** (place page) needs only test rows in debug mode, so it can fill gaps while A waits on decisions. **C** is data work that doesn't depend on either. Within each track, do the items in order.

Done already: stage validation (build-data), never going backwards (status.ts), the stale fallback (status.ts).

**A. Status pipeline**

- [x] A1. **Pipeline spec.** Decided 2026-11-29 (grill-me; rules in CLAUDE.md: Stack "Watcher", statuses.csv, Source rules).
  - **The watcher proposes, R approves.** It reads changed pages (text and photo) with an LLM and drafts rows; nothing is published until R merges. Why: alerts-only left R reading every page (筑波山 and ひたち海浜公園 give the stage mainly in a photo, others bury one line in a news post), which wouldn't fit 15 minutes a day; publishing on its own, with no track record, would let one misread 見頃 go live.
  - **One rolling pull request.** Each run adds to the single open watcher PR; merging publishes and redeploys. Why: it works from the GitHub phone app with nothing new to host, git records who approved what, and a skipped weekend means one PR, not three with conflicting rows.
  - **Model behind one interface.** R will try a free LLM first, the Claude API (paid, spending cap) if it falls short. Called only when a page's content changed. Free tiers: check daily limits and whether inputs are used for training (acceptable for public pages).
  - **Events too.** Sources may cover festivals and illuminations as well as plantings (schema change); the watcher proposes edition dates (`from`, `to`, `hours`, `dates_announced`). Plant stages always go to `statuses.csv`, never the YAML.
  - **A row only from a new dated report.** An unchanged page doesn't refresh a status. Why: otherwise "fresh" would mean "page still up", not "someone looked at the flowers". This replaces Operations' "add a same-level row to confirm".
  - **`date_basis` column** (private: `as_of` / `published` / `fetched`): the existing "record which" rule had nowhere to go. A post published 2/8 reporting 2/6 is 2 days older than it looks, which matters against 3–4 day freshness limits.
  - **Moved pages are flagged** (404, redirect, empty page); R finds the new URL. Why: a dead link would otherwise look like "nothing changed".
  - **Index sources** (`index: true` in sources.yaml; first chosen "flag only", changed the same day): the source URL is a list, and the watcher follows one link deep on the same site. Covers season indexes (土浦's `…/tulip-kaika-jokyo/` lists the last 3 years' pages; each year's page has a new URL) and blog-style lists with one post per update (弘道館's `/news/`). Why: a per-year URL goes silent every season, and with an index the new page is found without R. No new sources: same site only.
  - ~~**Start-of-season check**~~ (dropped 2026-12-01, see A8-11): on the first day of a planting's check window, every one of its sources is read once even if unchanged; a newest report from an earlier season is flagged as last season's page. Why: a live page that's no longer updated looks unchanged forever, so the LLM would never run and the planting would quietly run on its usual window all season. Flagging at the start of まもなく leaves weeks to find the new URL.
  - **The log**: one line per source per run, appended to a file in `watcher/` and committed. Why: it's kept across seasons (Actions logs last 90 days) and proves the watcher ran on a quiet day.
  - Decided without asking: page snapshots and photos aren't stored (only `raw_text` and a link); ひたち海浜公園 needs a headless browser (plain fetchers get an empty page); an approved row read from an official page is `kind: official`.
  - Parked: auto-publishing confident rows; X/Instagram (open question under Sources and platforms); cancelled/postponed (A3).
  - To build first: `date_basis` in the schema and CSV header, sources covering festivals/illuminations, and `index: true` on sources (CLAUDE.md now describes all three; the code doesn't have them yet). Then review which existing sources are index pages (弘道館, フラワーパーク, 笠間 look like it; 潮来's 令和8年 page should become its index).
- [x] A2. **When to check plantings.** Decided 2026-11-29 (grill-me; rules in CLAUDE.md: Source rules "Check cadence", Bloom scale, Freshness). Early-report rule dropped 2026-12-01, see below.
  - **Per source, not per stage:** a source is checked on every run from the start of any of its plantings' seasons until that season ends (was: from 30 days before; changed 2026-12-01 with the early-report rule), past peak included. Why: a source covers several plantings (ひたち: 10), so stage-by-stage cadence (R's first draft: out-of-season / soon / starting / peak daily / past-peak never) can't be applied to a fetch. Fetching is nearly free and the LLM only runs on changed pages, so the window mainly keeps year-round news lists (弘道館 `/news/`) from triggering reads off-season. Past peak stays checked: dropping it would leave 見頃過ぎ's freshness limits meaningless and miss late corrections.
  - **Twice a day** (~7:00 and ~18:00 JST): a 10:00 見頃 post can be live that night instead of next morning, a day out of a 4-day freshness limit.
  - ~~**An early report opens the season** (up to `EARLY_REPORT_DAYS` early).~~ **Dropped 2026-12-01 (R): seasons are fixed by the usual window.** First reason for it: kodokan-ume's season started 1/31, after 弘道館's 1/9, 1/20 and 1/30 posts. Why dropped: that was `starting_days` (7) being wrong for plum, not a missing rule. ume is now 21 (from the 2025–26 posts), so the season opens 1/17. A confirmed report inside the season already beats the estimate; what's lost is reports before it, which are まもなく-level (12/23's single tree, 1/9's 9 trees), and まもなく matters far less to visitors than 見頃. Data fixes this, not logic: early reports go to the window review (A2b), which corrects `starting_days` and windows.
  - **Reports before the season are saved, flagged, unused** (弘道館's 12/23 post, 39 days early): the record of real dates feeds window review and v2's forecasting.
  - **Mapping rule: the level is for the planting as a whole.** The 12/23 post was one flower on a famously early tree; under "anything before 7分 = 咲き始め" it would have counted as 咲き始め. Now a few flowers or one early tree is まもなく, and parts go in `note` (as 早咲き/遅咲き already did).
- [ ] A2b. **Window review after each season**: a small script lists, per planting, the first 咲き始め and 見頃 report dates against its usual window, so R can correct windows and drop `provisional`. The usual-window fallback gets less made-up every year. First run after plum season (March 2027).
- [x] A3. **When to check festivals and illuminations.** Decided 2026-11-29 (grill-me; rules in CLAUDE.md: Source rules "Check cadence", Features "Cancelled").
  - **Two speeds by distance**: not announced → weekly from 90 days before the expected start (the last edition with dates, one year on), every run from 30 days before; announced → weekly until it ends (catches added hours, fee changes, cancellation); cancelled → not checked. Why: the data only knows announced or not, so R's seven states collapse: completed / tentative / unconfirmed are the > 90 / 90–30 / < 30-day distances, confirmed-notsoon / -soon are one weekly state, postponed is just new dates.
  - **`cancelled: true`** on an edition, shown as 「2027年は中止」 on the place page; no dot, no gold pin, no borrowed dates. Why: a visitor who heard of the event gets an answer instead of silence that looks like missing data. Parked: checking a cancelled edition for reinstatement.
  - To build (with A1's schema changes): `cancelled` on editions, the place page's 中止 line.
- [x] A4. **Sanity checks in `build-data`**: fail (or warn) on a status row dated outside its planting's season, or one that would go backwards. In the build rather than only the watcher, so they also catch rows R types by hand.
- [x] A5. **Watcher**: fetch the sources on the cadence from A2/A3 (polite: identifying user agent, robots.txt), detect changes, write the A1 log. Python on a GitHub Actions cron.
- [x] A6. **Morning digest.** Decided 2026-11-30 (rule in CLAUDE.md: Stack "Watcher"). Triggers and per-entry content are in Operations.
  - **The digest is the watcher PR**, not email or LINE: its description lists the proposed rows and the flagged places (Operations' triggers), rewritten each run. R checks it on GitHub (phone app or web) each morning. Why: the PR already exists for approving rows (A1), so one place to look and nothing new to set up or pay for.
  - **An empty run still leaves a note**: the description ends with the last run's time and counts (checked / changed / failed), e.g. 「11/30 7:02 — 48 checked, nothing changed」. Since the log (A1) is committed to the PR's branch every run, a PR is always open, even on a quiet day. Why: silence can't be told apart from a watcher that stopped running.
- [x] A7. **Entering a status.** Decided 2026-11-30.
  - **Most days: merge the PR as it is.** Small fixes (a level, a date) can be made in GitHub's file editor on the PR branch, phone included.
  - **Bigger edits: a Statuses tab in the photo tool**, working on the watcher branch: approve, change or drop proposed rows, and add a row for a flagged place (planting picker, level, date, `date_basis`, kind, source), checked against the schema before it's written. Why: hand-editing `statuses.csv` invites wrong IDs and column slips, and the build would only catch them after the push. A tab rather than a second tool: one dev page to start, and it already reads `data/`.
  - **PC only** (R, 2026-11-30); phone-only days use GitHub's editor. A hosted version would need a GitHub login and a token.
  - To do once the tab exists: rename the photo tool to a broader name (folder, `npm run` script, README, CLAUDE.md).
- [ ] A8: Implementations of A1 - A7. Planned 2026-12-01. Each step lists Claude's check (C) and R's check (R). Steps 1–16 (4 dropped) should be running in production by ~12/31, ahead of the 弘道館 and 偕楽園 plum seasons (and check windows), which open ~1/17; 6, 17 and 18 may slip. Until then R can enter rows by hand once steps 1 and 5 are done.
  - Decided 2026-12-01: **watcher in TypeScript**, not Python (it reuses `schema.ts` and `status.ts` instead of rewriting the season, cadence and row rules in a second language; one test runner, one npm setup). **Gemini API free tier first** (Japanese and photo reading; inputs may be used for training, fine for public pages). **A backwards row fails check-data; an out-of-season row only warns** (A2: kept, unused). **A wrong row is fixed or deleted**, since "never backwards" would otherwise keep a misread 見頃 all season; git keeps the history.
  - Decided without asking: `watcher/state.json` keeps page-text hashes, not snapshots; the watcher never force-pushes, so R's edits on the branch stay; the start-of-season check runs on the first run on or after the window opens, so a missed cron day doesn't skip it.
  - Decided 2026-12-01 (terms in GLOSSARY.md, "Sources and operations"): **one script, eight stages, each its own module**: schedule-checks, fetch-pages, compare-pages, read-pages-llm, make-drafts, validate-drafts, assess-plantings, update-pr. Then R reviews and merges; Cloudflare builds and deploys on the merge. Why one script: separate Actions jobs would pass pages and drafts between them as uploaded files, extra plumbing for nothing R would see; modules give the separation that matters (each tested alone, dry-run flags stop after a stage). Why assess-plantings is its own stage: staleness belongs to a planting, not a page check, and a page no one updates produces no draft.
  - **The LLM answers, code writes.** read-pages-llm returns structured findings (zod schema, Gemini structured output) about what the page says; `subject` is limited to labels for what the source covers, so it can't invent one. make-drafts (code) maps labels to IDs and fills `kind`, `source_id`, `date_basis` etc., and only it edits the YAML (only an edition's `from`/`to`/`hours`/`dates_announced`/`cancelled`) and appends to the CSV. Why not let the LLM write rows or edit the YAML: it could change any field, the PR diff would be noisy, page text could steer it into changing fees or notes (pages are untrusted input), the prompt would have to track the schema, and IDs could be typo'd. Why not two LLM calls (read, then draft): twice the free-tier use, and the second call loses the page. Structured output guarantees the shape, not the truth: a misread value is caught by validate-drafts, R's review and the eval.
  - Decided 2026-12-01 (R, after A8-3): **the LLM reads the page as a visitor sees it, text plus a screenshot, and says where each value came from.** Why: 日立さくらまつり's 2027 dates are in a banner image (4/1〜4/11, メインイベント 4/3・4/4); the text version of that banner says 4月3日から4月11日, clean, plausible and wrong. A text-only read proposes 4/3, and the verbatim `raw_text` rule as first written would have dropped the true, image-only date and kept the wrong one. Same family: 筑波山's 第54回 post gives 令和8年2/7(土)〜3/15(日), last year's dates copied (2/7 is a Saturday in 2026, not 2027). So: screenshots at fetch (step 9), image hashes in change detection (step 10), an `evidence` list per finding (step 12), cheap date checks (step 13) and the evidence in the digest (step 14). Screenshots are sent to the LLM and dropped, not stored (A1). What stays R's: a source wrong in both text and image.
  - **Schema and build checks**
  - [x] 1. **`date_basis` column** (built 2026-12-01) (private) in schema and CSV header. Decided 2026-12-01 (grill-me): required on official/admin/user rows, must be empty on forecast/usual rows (a forecast's `date` is the day it predicts, so no basis fits); `fetched` = the day the page was read, by the watcher or R; record only, the app uses `date` as is. Why not age `fetched` rows faster: it would be a guess, and twice-daily reads keep a fetched date within about half a day of the change. C: build-data tests (report row without it fails; forecast row with it fails; not in places.json). R: type a test row in statuses.csv, `npm run check-data`; drop a column, read the error.
  - [x] 2. **Sources cover festivals and illuminations** (built 2026-12-01) (`festival_ids`, `illumination_ids`), plus `index: true` and `fetch: browser` (ひたち海浜公園). Build cross-checks the IDs. Also rename the sources' `checked` field to `vetted` (decided 2026-12-01 with the pipeline terms, so "check" always means the watcher; see GLOSSARY.md). C: tests for unknown IDs. R: check-data on an edited sources.yaml.
    - Decided 2026-12-01 (grill-me): **`planting_ids`, `festival_ids`, `illumination_ids` each optional, at least one non-empty** (a festival-only page shouldn't need `planting_ids: []`; a source covering nothing would never be due). Each list must name its own kind (plantings and illuminations share one ID namespace). **`vetted` is a record only**: the watcher checks every listed source, and an unvetted page still gets R's review in the PR; it describes the whole coverage, so adding a festival R hasn't confirmed on that page makes it `partly`. **`checked_against` → `vetted_against`** in the same commit. **The watcher fetches only `sources.yaml`**; `official_urls` are visitor links (sources stay in one file because a source can cover several places, e.g. mito-kanko-ume, and the watcher works per source).
    - **Index sources follow every new same-site link, no keyword** (R, 2026-12-01). Why: a wrong keyword would silently miss posts, the worse failure; the LLM already returns no findings for an unrelated post, and 弘道館 posts a few times a month, so the cost is small. **Plus the last page with findings is re-fetched each run** and read if its text changed: that catches a season page updated in place (土浦), with no `season`/`posts` label to get wrong. **First run: the first 10 links in page order, once** (news lists put the newest on top); reading none would miss 弘道館's ~12/23 post if the watcher starts ~12/31, reading all would cost dozens of calls on nav and old posts. Decided without asking: same site = same host, ignoring `www.`; 10 is a named constant. (First run and the start-of-season check changed 2026-12-01 in A8-11.)
    - Decided without asking: `vetted`, `index` and `fetch` are private; the coverage lists stay public like `planting_ids`; `fetch` takes only `browser`; duplicate IDs within a list fail.
  - [x] 3. **Source review (data)** (done 2026-12-01): mark index sources (弘道館, フラワーパーク, 笠間; 潮来 → its index URL); propose festival/illumination sources from their `official_urls`, each approved by R (new sources). C: check-data passes; a list of every feature with no source. R: approve the sources, read the no-source list.
    - Result: 30 sources, every festival and illumination covered. Also 筑波山 → its site top (the post URL was a 404 after the site's season reset), 北茨城 → the new site's blog (ameblo stopped July 2026), `senbako-sakura` gained its first source and `heiwa-dori-sakura` a second (the festival site's 開花状況 posts). フラワリング removed as a festival (R: a run of flowerings, not an event). 19 plantings still have no source and run on their usual windows; none is plum.
    - Found while checking: festival dates are a useful cross-check on usual windows. 古河's window (3月下旬〜4月上旬, from a travel site) fitted 源平, not 矢口, the main variety (3月中旬〜下旬 on the official page): changed.
  - [x] 4. ~~**`EARLY_REPORT_DAYS` (30)** in status.ts~~ **Dropped 2026-12-01** (R: unnecessary complexity; why under A2). Instead, ume's `starting_days` went 7 → 21 from 弘道館's 2025–26 posts (first clear 咲き始め 1/30), so its season opens 1/17. Not 30, which matched the posts' earliest reading (1/20): many places never get a report, and an estimate that shows 咲き始め too early is worse than one a few days late (rule in CLAUDE.md).
  - [x] 5. **A4 checks in check-data** (built 2026-12-01; the season comes from `windowForDate` in status.ts, shared with the app): backwards row fails; row outside every season warns "saved, not used". The build gets a warning level. C: tests. R: type a backwards row (failure), then one dated before its season (warning).
    - Decided 2026-12-01 (R), found while checking seasons: **a stale 見頃 follows the usual window down after it ends** (rule in CLAUDE.md, "Never go backwards"). Why: 弘道館's last 2026 post was 2/25 (about 見頃), nothing after; stale reports kept their level until the season's end, so the pin would have said 見頃 until 4/9. The 30-day tail stays (late years and late 見頃過ぎ posts still count). Only lowers a stale 見頃/見頃過ぎ; a stale 咲き始め in a late year isn't pushed past 見頃 on a guess.
  - [x] 6. **`cancelled: true`** on editions (built 2026-12-01): no dot, no gold pin, no borrowed dates, 「2027年は中止」 on the place page. C: tests, debug screenshot. R: a test edition set cancelled on the debug site.
    - Decided 2026-12-01 (grill-me; rules in CLAUDE.md: "Cancelled", "イベント / Events section"). **The festival section becomes イベント, with 開催中 / 開催予定 / 中止 tags** (R). Why: it only listed festivals running today, so a cancelled one (no dates, never running) would never have appeared; once the section isn't "on now", upcoming announced festivals belong there too. Only 開催中 gives the map dot. **A cancelled festival shows from its plantings' season start until they pass 見頃** (R): a notice matters ahead of time and around when it would have run, not weeks after; by stage rather than dates because most cancelled editions have none, and borrowing last year's would break the no-borrowed-dates rule. **The cancelled row hides fees, parking and night events** (they describe an event that isn't happening; a 2026 fee would read as current). **The year comes from the edition ID** (`-2027`), checked by the build, rather than a new `year` field: every ID already ends in it. **A cancelled illumination is シーズン外 with 「今シーズンは中止」**: its season spans two years (2026-27), so a single year would mislead. Decided without asking: a cancelled edition with dates can still be next season's placeholder (they were real dates); the 開催中のイベント filter is unchanged.
  - [x] 7. **PR check workflow** (built 2026-12-01, `.github/workflows/check.yml`: check-data, tests, types, lint as separate steps; PR #1 went green, red on a backwards row, green after the revert. No format check: prettier flags the generated basemap sprites): `npm test` and check-data on every pull request. C: a test PR goes green, a broken row turns it red. R: see both on GitHub.
  - **Watcher, local dry runs**
  - [x] 8. **Cadence** (built 2026-12-01: `watcher/schedule-checks.ts`, `npm run watch -- --dry-run [--date …]`; state.json not written yet, that's step 10): `npm run watch -- --dry-run --date 2027-01-15` lists the sources due that day and why (A2/A3), built on status.ts. C: real-date tests. R: run it for a few dates, read the list.
    - From A8-2's grill: the weekly event cadence needs each source's last-checked date, which `state.json` doesn't list yet. Store it there (a missed cron run is then picked up next run) rather than fixing a weekday. schedule-checks reads `data/` through check-data's loader (not places.json, which lacks the private `index`/`fetch`), plus `state.json` and the date; not statuses.csv (check windows follow the usual season).
    - Decided 2026-12-01 (R): **the next edition is assumed once the last one ends** (unannounced, one year on). Why: all 6 illuminations list only 2025-26/2026-27; without this, each would go unchecked after February until R remembered to add an empty edition. **A festival with no dated edition expects its start at its plantings' season start** (春バラ, 北茨城 あじさい祭り). Why: festivals are built around their plantings; weekly all year would be ~52 pointless checks each.
  - [x] 9. **Polite fetch** (built 2026-12-01, `watcher/fetch-pages.ts`, `npm run watch -- --fetch [--all|--only id]`). Decided: user agent `KisetsuDoki/1.0`, name only (R). Decided without asking: every page rendered in Chromium; robots.txt per site per run; 5 s between pages on one site; 30 s timeout; main text = visible text minus header/nav/footer/aside (Mozilla Readability tried first: it kept footers on most municipal pages); under 50 characters = empty; screenshot full page capped at 6000 px. First run on all 30 sources: all ok, including the six that answer with HTTP 202 (笠間, 下妻, 筑西, 常陸太田, 桜川 観光協会, 日立さくらまつり; a plain fetch gets an empty page): their check script passes in a real browser. Off-season pages are short (日立 平和通り: no observations in December). Then fixed four ways a live page could be missed silently (R, 2026-12-01): a "page not found" or bot-check/「アクセスが集中」 page served as HTTP 200 is not-found / blocked (phrases in the title, or in the text of a page under 1000 characters); the page is scrolled once before reading, so lazy-loaded text and images are there; sidebars (`aside`) stay in the main text; a broken HTTPS certificate is read anyway and flagged (`certificateError`). Left until a source needs them: linked PDFs, iframes, closed tabs/accordions. Still unknown until the first Actions run (step 15): whether some sites block GitHub's overseas IPs.
    - Original step: identifying user agent, robots.txt, timeouts, one request per host at a time, main-text extraction, Playwright for `fetch: browser`. Each source reports ok / 404 / redirect / empty / blocked. **Plus a full-page screenshot of every page that will be read** (so Playwright renders every source, not only `fetch: browser` ones; about 30 pages twice a day). Index list pages need no screenshot, only the posts read from them. C: tests on small made-up pages. R: `--fetch`, check every source.
  - [x] 10. **Change detection, state and log** (built 2026-12-01: `watcher/compare-pages.ts`, `state.ts`, `log.ts`, `npm run watch -- --run [--live]`; a local run writes to `watcher/out/`). Decided without asking: the log is `watcher/log.csv`; a failed fetch keeps the last good hashes; `last_checked` updates on any outcome; a start-of-season check counts as done only after a successful fetch. Fetching all 30 sources twice, one page changed on its own: 常陸太田's page-view counter, so lines that are only a number are left out of the comparison, and images are compared as a set (a reshuffled carousel isn't a change). Original step: `watcher/state.json` (text hash plus a hash of the main content's image URLs, so a swapped banner with unchanged text still counts as changed; posts seen, start-of-season checks done) and the A1 log, one line per source per run. C: tests (same text = unchanged; 404 flagged). R: run twice, read the log.
  - [x] 11. **Index sources** (built 2026-12-01: `watcher/follow-index.ts`; state.json's `index` per source; the log's new `page` column; `--fetch` lists what each index source would do with its links) (was "and start-of-season trigger"; the trigger was dropped): follow new same-site links in the main content, re-read the last page with findings when it changes. Also remove the start-of-season check and `noRecentInfo` from the code. C: tests on made-up list pages. R: `npm run watch -- --fetch --only kodokan-ume-status` lists the posts it would read.
    - Decided 2026-12-01 (grill-me; rules in CLAUDE.md: "Index sources", "Flags", "Never go backwards"). Checked first on six real index pages: 弘道館 and 潮来 put posts first; フラワーパーク's main content opens with 11 breadcrumb and category links; きらくやま's site marks no header or menu, so its main content has 306 links, menus first.
    - **The index page itself is never read by the LLM** (R). A top page that also carries the status (筑波山 `umematsuri.jp`, `hitachifudoki.jp`, `kankou-hitachi.jp/sakura/` may) gets a second, non-index source with the same URL. Why: reading the index too would cost a call every time a post appears; a data fix beats a rule.
    - **Links from the main content only** (header, menus, footer left out, as for the main text). **First run reads nothing and marks every link seen** (R). Why: "the first 10 in page order" read breadcrumbs at フラワーパーク and menus at きらくやま. A source's first run comes when it first becomes due, so the links already there were posted while it wasn't checked, mostly before its season (弘道館's 12/23 post, before 1/17, wouldn't be used anyway). A report already up when a source is added mid-season is entered by R when adding it.
    - **At most 10 new links read per run; the rest marked seen unread and flagged** (R). Why: more than 10 new posts in 12 hours means a redesign (old posts under new URLs) or a long gap, and carrying them over would spend days of calls on nothing.
    - **A failed post is retried for 3 runs, then marked seen and flagged once** (R). Why: a deleted post would otherwise flag twice a day all season.
    - **`posts_seen` is kept forever**, not pruned to the links now on the page. Why: a rotating "popular posts" box would make old posts look new.
    - **The start-of-season check is dropped, for every source** (R). Why: on a season's first day (弘道館 ume, 1/17) a healthy page updated in place and an abandoned one both show last season's report, so the forced read flagged both; on an index source it flagged last season's post every season. It also spent an LLM call to learn what the hashes already say ("unchanged since last season"). Silence is judged on the planting instead, from when it's abnormal: the usual 咲き始め start (ume: 1/31). Lost: about two weeks of earlier warning that couldn't tell healthy from dead anyway. The "last season's page" flag goes with it; a report dated before its season is still flagged.
    - **One planting flag** (R): flagged every run while its shown status is an estimate, from the usual 咲き始め start to the end of the usual window. Merges "no report yet", "stale while in season" and "3 weeks with no update" (stale always comes first: limits are 6–14 days).
    - **"No recent info" dropped from the app** (R). Why: its only effects were a grey pin, which reads as "over" (a frozen 咲き始め in a late year turned grey just as the plum usually peaks), and 「最近の情報なし」 before a 「最終確認」 date that already shows the age; the planting flag now covers the alerting. A stale status shows as an estimate with its 最終確認 date; B1 is the only design question left.
    - Decided without asking: a link whose path is the index's own (paging, sorting: 弘道館's `?page=2`) is skipped; one last page with findings per source; mailto/tel, `#` anchors, PDFs and images are skipped.
    - Parked: a festival or illumination edition still unannounced at its expected start gets no flag (the planting flag covers plantings only).
    - Built and tried: a first `--run` on a debug date marked each index source's links seen (弘道館 10, フラワーパーク 16 with its menus, きらくやま 214); with two 弘道館 posts removed from the seen list, the next run fetched and read exactly those two. Flags are printed for now; the digest (step 14) will show them.
    - Top pages checked: 筑波山 `umematsuri.jp` and `hitachifudoki.jp` only list posts (index only is right). `kankou-hitachi.jp/sakura/` carries the festival's 開催期間 line and banner itself: added a second, non-index source on the same URL for `hitachi-sakura-matsuri` (`hitachi-sakura-matsuri-top`, approved by R).
  - **LLM reading**
  - [ ] 12. **LLM interface, Gemini provider and a fake provider for tests**. Output validated with zod. The model gets the text and the screenshot in one call, and each finding carries `evidence: [{ where: text | image, quote }]`. A text quote must appear verbatim in the page text, else the finding is dropped and flagged; an image quote can't be checked that way, so an image-only finding is always flagged, never a clean proposal. When text and image give different values for the same fact, the finding carries both and is flagged as a conflict. C: tests, plus an eval: R confirms levels for ~10 real past posts, Claude reports how many the model gets right. The eval also holds the 日立さくらまつり banner (true 4/1〜4/11 vs text 4/3) and 筑波山's 第54回 post (copied 2026 dates), so a model or prompt change that loses the image read shows up there. R: create the AI Studio key (local `.env`, git-ignored), run `--read kodokan-ume-status` and compare with the page.
  - [ ] 13. **Writing proposals**: rows appended without duplicates; edition dates written into the YAML with its formatting kept; reports dated before their season flagged; then check-data, and a failing row is flagged, not proposed. **Date checks on proposed edition dates** (flag, never reject): a stated 曜日 that doesn't match the date in the proposed year (catches 筑波山's 令和8年 copy); dates equal to the last edition's or already past; a start more than 14 days (a named constant) from the last edition's start one year on; a festival that doesn't overlap its plantings' usual windows. C: tests. R: local run, `git diff`.
  - **GitHub**
  - [ ] 14. **Digest**: the PR description (Operations' triggers and entry content, last-run line). Each proposed value shows its quote, where it came from (text / image) and a link to the page; a text-vs-image conflict shows both values side by side, and each step-13 date flag says which check fired, so R checks the page knowing what to look for. C: snapshot tests. R: read the printed digest for a debug date.
    - Decided 2026-12-01 (R): **a "no report yet" flag from the usual 咲き始め start** (assess-plantings; rule in CLAUDE.md). Why: a source that loads fine but no longer carries the status where it's read (moved to a PDF, an iframe, a closed tab; an unknown bot-check page) gives "changed, no findings" every run and no flag; with no report yet nothing goes stale, so the 3-week flag was the only catch (弘道館: ~2/7, two weeks before the usual 見頃). Repeats every run until a report is merged or the season ends. **No dismiss list**: R clears it by entering what the page shows as an `admin` row, so the manual check produces data, and a broken source can't be silenced by mistake.
  - [ ] 15. **Rolling PR** on a `watcher` branch, run by hand (Run workflow button). Continues from the branch tip; after a merge the next run starts the branch again from main. Pushes made by Actions don't trigger other workflows, so the watcher runs check-data itself and the digest says so. R's step: turn on "Allow GitHub Actions to create pull requests". C: one run, the PR appears. R: open it on the phone, merge, see the test site update.
  - [ ] 16. **Cron** (~7:00 and ~18:00 JST), Gemini key as a GitHub secret. C: two scheduled runs in the log. R: next morning, the PR's last-run line.
  - **Statuses tab (A7)**
  - [ ] 17. **Statuses tab in the photo tool**: writes only while the watcher branch is checked out; approve, edit or drop proposed rows, add a row (planting picker etc.), schema-checked before writing. C: tests for the write function. R: use it on the branch, push, see the PR update.
  - [ ] 18. **Rename the photo tool** (R picks the name).

**B. Place page details**

- [ ] B1. **Confirmed vs estimate on the place page**, with the freshness label ("公式 · 2日前" / "例年") and the source link. The map no longer shows it (one ring width since 26 Nov), so this is the only place a visitor can tell. ("No recent info" was dropped 2026-12-01, A8-11: a stale status is an estimate with its 最終確認 date, so this is the only case left.) Test with made-up rows in debug mode.
- [ ] B2. **Links spec**: which links appear for plantings, illuminations, 公式サイト and 開催中のイベント. Includes the シーズン外 rows: each repeats the place's official link (ひたち海浜公園: ten identical `hitachikaihin.jp ↗`), the loudest thing in that section and a duplicate of the one under 施設情報. Decide which rows get a link at all. (From 6.10's second pass, 28 Nov.)
- [ ] B3. **Practical info layout (施設情報)**: long values such as ひたち海浜公園's 休業日 run to four dense lines. Decide how hours, closed days and fees are written and laid out. (From 6.10's second pass, 28 Nov.) Do after C1 if new fields are added, so the layout is done once.
- [ ] B4. **Directions button** (opens the phone's maps app at the place's point; check what Google/Apple Maps links allow).
- [x] B5. **Timeline**: tabled 2026-11-30, moved to Parked.
- [ ] B6. **Instagram embeds** on the place page (official embeds only, per CLAUDE.md). Last: depends on which accounts and posts, and on the Instagram questions under Sources and platforms.
- [ ] B7. **Amount of info**: Basic info immediately visible (e.g. 可 for pets. Clickable arrow that drops down details (additional cost, terms and conditions, etc)). The watcher checks every N months if details have been updated.


**C. Data**

- [x] C1. **New fields: pets, disabled parking.** Schema, build checks and the two 施設情報 rows built 2026-11-29; the 施設情報 label column now fits its longest label up to 7.5em (障害者用駐車場 broke mid-word at 5.5em). Values still to look up. Decided 2026-11-29 (rule in CLAUDE.md, "Pets and disabled parking"): `pets` (`allowed` / `not_allowed`, plus `pets_note_ja`/`_en`) and `accessible_parking` (`true` / `false`), empty = not shown.
  - Why: first drafted as "yes or empty", dropped because some places explicitly forbid pets and that's worth saying. Pets, not dogs: official pages say ペット. A note field because 可 for a park that bans pets during its まつり would mislead; festival-only rules go in the place's note rather than a festival field until a real case needs more. 「（補助犬は可）」 is added by the app to every 不可, since assistance dogs can't legally be refused and a bare 不可 would suggest they are. "Parking for disabled visitors" over "Accessible parking", which reads as "easy-to-reach parking" outside the US; 障害者用駐車場 over the formal 車いす使用者用駐車施設 (narrower and long).
  - To do: schema + build check, the two 施設情報 rows (do with B3's layout), then look the values up per place on official pages (empty where a page doesn't say).
- [ ] C2. **English translations** of all `*_ja` text. Per CLAUDE.md, R translates and nothing is machine-translated, so "the pipeline handles JA → EN" would break that rule. Options: keep it fully manual; or let the pipeline flag `*_ja` text that changed so R knows which `*_en` to update; or change the rule (R's call). The second seems the useful part.
- [ ] Remove the year from illuminations? It looks weird in the シーズン外 section especially if it's closer to the next one
- [ ] C3. **コキア（緑） needs its own stage labels** (R, 2026-12-01). It's `kind: bloom`, so it shows 開花前 / 咲き始め / 見頃, but green kochia doesn't flower: what changes is the plants filling out. Only one planting uses it (`hitachi-seaside-kochia-green`). Options: the leaf labels (青葉 … wrong word for green kochia too), its own label set, or a per-species label override. Decide before summer; a schema change, so R's call.
  - Decided 2026-12-01 alongside: **flower level 0 is 開花前 / Pre-Bloom**, no longer まもなく / Soon (rule in CLAUDE.md, Bloom scale). Why: まもなく read as "見頃 soon", but 咲き始め comes next and 見頃 can be 3–5 weeks away (plum); 開花前 is a state, like 青葉, and fits every flowering species (つぼみ didn't: ネモフィラ, ヒマワリ are 生育中 before buds show). Kept in the default filter so early-season places stay on the map. まもなく stays for illuminations, where "soon" is true.

### Phase 3 – Polish and field test 

- [ ] Front page and update feed. Grilled 2026-12-01; rules in CLAUDE.md ("Pages, app name, logo and news"). Why:
  - **A news page, because the audience isn't on social media.** Many likely users are 50+ and not on X or Instagram (according to R's wife). The site is the master copy; social posts mirror it. 
  - **Front page at `/`, map at `/map/`** (changed later on 2026-12-01, R's wife's suggestion; first decided as "the map stays the home page"). Search engines index text, and the map page has almost none before its JavaScript runs; the front page also explains the site before a first-time visitor from a search sees a bare map. The extra tap for regulars is mostly avoided: bookmarks and shared links point at `/map/`, and the installed app opens there. The front page has to be worth landing on (いま見頃 cards, news), not a gate. Moved now, before the pipeline, because installed apps and shared links get tied to the address at launch; the content waits for Phase 3 (いま見頃 needs real statuses). The logo links home on every page (logo = home is what people expect). News isn't a sheet tab: the sheet's tabs follow the map (visible area, filters), news doesn't, and older readers are least likely to find a third tab. 「地図に戻る」 currently goes to the map's opening view. It should go back to where the reader was when they came from the map.
  - **Entry point:** a labelled お知らせ button on desktop (a bell alone is ambiguous); on phones a logo button at chip height, since a labelled chip would push the chip row into sideways scrolling once the × buttons show. The unread dot is what gets it tapped. If the logo proves too subtle in testing: widen it to "● お知らせ" while unread (fits only with the filters at their defaults).
  - **Red dot:** the usual "new" colour; blue already means festival on, pink is a stage ring.
  - **Layout like R's SOLA site:** newest post in full, headline list below, so titles are required. Per-post addresses so a social post can link to one. Photos uncropped (full-length is fine on a news page).
  - **Hand-written only:** statuses already show on the map; auto-posts would bury the real news in peak season.
  - **Future-dated posts wait for their date**, so R can queue posts in a quiet week without a redeploy.
  - Renamed 2026-12-01 to 季節どき / Season Doki (no "Ibaraki", in case other prefectures come).
  - To do: tab title with a descriptor for search (季節どき｜茨城の花・紅葉・イルミネーション); without one a search result gives no hint what the site is.
  - Parked until other prefectures come: a Kanto prefecture picker on the front page, centring the map on the chosen one (the list already follows the visible area). Large named buttons (茨城・栃木・群馬…) first, which are easier for older readers than tapping shapes; a map image only as decoration, drawn from open boundary data (国土数値情報 or Natural Earth), not copied from another site.
  - Parked: a map banner for important posts (place pages already show 中止 and 本日休園); automatic posts for new places and statuses; a PWA icon from the logo; renaming the repo and the `/FloraMap/` test-site path.
  - Built so far: map-page entry (name, logo, お知らせ button, dot style), the map moved to `/map/` with old-link forwarding, and placeholder front and `/news/` pages. Still to build: front page content and wording, `data/announcements/` schema and build, the news page, the unread logic.
- [ ] **By early January 2027** (about a month of slack before plum season): set up production hosting. Tabled until then on 2026-11-29; the GitHub Pages test site covers testing meanwhile.
    - New Cloudflare account for this project (not the one hosting R's wife's site): separate billing, free-tier limits and API tokens, and the project can be handed on alone.
    - Buy a domain in that account (Cloudflare Registrar, at cost; no `.jp` there). Before launch, because installed PWAs and shared `?place=` links are tied to the address. No "ibaraki" in the name if other prefectures may come.
    - Connect the repo to Cloudflare Pages (settings in README.md) on that domain.
    - Basemap on Cloudflare R2 (`VITE_TILES_URL`) on a `tiles.` subdomain, with a CORS rule for the app's address (r2.dev is rate-limited and not for production).
- [ ] Once it's running on Cloudflare, test and look at Cloudflare's analytics for performance. Also run own diagnostics. Improve if necessary/practical.
- [ ] Visit 2–3 places to test on a phone outdoors.
- [ ] Attribution, source links, disclaimer ("check official site"), privacy policy.
- [ ] Privacy-friendly analytics (e.g. Plausible or Cloudflare Web Analytics).
- [ ] PWA implementation
- [ ] 現在地 button (use an icon)

### Phase 4 – Soft launch for plum season (late January / February)

- [ ] Live for Mito, Tsukuba-san and other plum places; Koga peaches in March.
- [ ] Social media accounts: X, Instagram
- [ ] Run the update routine daily (about 10 minutes a day in season).
- [ ] Optional: a video to bring in first users.
- [ ] Email individual places about using photos

### Phase 5 – Spring peak (late March to May)

- [ ] Cherry, nemophila, azalea, roses: the highest-traffic test.
- [ ] Contact parks with a live product to show (starts the v2 park admin page).
- [ ] Decide on v2 from the numbers.
- [ ] Add more blooms for less crowded seasons, like chrysanthemum in the fall.

## Places/plantings to add for v1 (not sure )

- [ ] Sairenji 西蓮寺: ginkgo, sakura, red spider lily
- [ ] Kasama Inari Shrine: chrysanthemum, wisteria
- [ ] Kasumigaura park: tulips https://www.city.tsuchiura.lg.jp/kasumigaurasogokoen/ohana-joho/tulip-kaika-jokyo/
- [ ] 偕楽園 has 桜 listed, but it's not in the park proper. It's outside of the park, across the train tracks, in a place called 偕楽園 桜山. 
- [ ] Tsukuba Science Expo Memorial Park: ginkgo, sakura
## Ideas parked for later

Not v1 unless a real place needs it.

- **Timeline** on the place page (was B5; tabled 2026-11-30): a planting's status history drawn as a bar. Wait until `statuses.csv` holds enough seasons for one to show something, probably a few years.
- **Stages:** per-flower LEAD values; per-species freshness limits; official vs user report conflicts (v2, once user reports exist).
- **Data:** the 32 `in_v1: no` places; 桜川市総合運動公園 and SAKURAフェスティバル (parked: no plantings); general events via the `kind` field; city illuminations (streets, plazas, stations: e.g. ヒタチ スターライト, removed 2026-11-28, in git history); other prefectures (the folder layout is ready for them).
- **Look-ahead**: similar to the debug mode, users can select a date in the future, up to a reasonable limit (couple weeks to a month), to see what's happening on that date. UI will indicate that blooms are predictions.
- **Platforms:** Android and iOS apps
- **In-app search function:** As more places get added, it would be handy for users. Search for places, species, event names
- **Sakura split:** split sakura into different species that have vastly different flowering periods. the main upshot I can think of now is that kawazu, which is a much brigher pink, gets its own icon
- **Agentic place finder/analyzer** Finds places, or if given a place, finds the relevant info so a yaml file of that place and its plantings can be fully written

## Success metrics and risk

- **Freshness:** at least 90% of in-season official places updated within 48 hours.
- **Usage:** weekly users at peak, taps through to directions, return visits.
- **Workload:** in-season upkeep stays under about 15 minutes a day. If it doesn't, automation moves up in v2.

**Biggest risk:** 9 weeks is tight alongside a day job. If it slips, drop the plum launch and aim for **nemophila in early April**, the date that matters most, since April is Hitachi Seaside's peak month.
