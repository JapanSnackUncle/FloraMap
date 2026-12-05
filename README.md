# Ibaraki Flora Map / 茨城フローラマップ

A map of seasonal flower, autumn-leaf and illumination places in Ibaraki, showing how far along each one is right now. Rules and decisions: `CLAUDE.md`. Terms: `GLOSSARY.md`. Roadmap: `reference/plan.md`.

## Develop

Needs Node 24 (see `.node-version`).

```
npm install
npm run dev        # local site with hot reload (rebuilds data on change)
npm test           # unit tests (Vitest)
npm run lint       # ESLint
npm run format     # Prettier
npm run build      # type-check and build to dist/
```

## Data

`data/` is the master copy: edit the YAML and CSV files directly. Open data to-dos are in `reference/staging/import-report.md`.

```
npm run check-data   # validate data/ only; lists every problem with file and field
npm run build-data   # validate and write public/data/places.json
```

**Pull requests are checked automatically** (`.github/workflows/check.yml`): `check-data`, the tests, the TypeScript types and lint, each its own step. A red cross on the PR page says which one failed; it doesn't block merging, it means don't merge yet. Pushes made by GitHub Actions (the watcher's) don't trigger it, so the watcher runs `check-data` itself.

`npm run dev` and `npm run build` run the data step first, and `npm run dev` re-runs it whenever a file in `data/` or `photos/` changes. Any data problem stops the build, so bad data never reaches the site. The schema is `src/lib/schema.ts`; fields like `editor_notes` are private and never written to the JSON.

## Watcher (Phase 2, in progress)

The script that checks the status sources and proposes rows (CLAUDE.md, "Status pipeline"; stages in GLOSSARY.md). So far its first three stages: pick the sources due on a day, fetch them, and see which changed.

```
npm run watch -- --dry-run                    # sources due today, and why
npm run watch -- --dry-run --date 2027-01-17  # the same for any other day
npm run watch -- --fetch                      # fetch the sources due today
npm run watch -- --fetch --all                # fetch every source (checks every URL still works)
npm run watch -- --fetch --only kodokan-status
npm run watch -- --read mito-ume-matsuri-status        # fetch one source now, print what the LLM finds
npm run watch -- --read kodokan-status --url https://kodokan-ibaraki.jp/news/detail?id=2270
npm run watch -- --run                        # schedule, fetch, compare, read, propose; state, log, digest
```

`--run` is a whole run so far (stages 1–4): it fetches the due sources, marks each changed, unchanged or failed, reads the changed ones with the LLM (printing each finding), and appends one line per source to the log, with the number of findings. A page that couldn't be read (no API key, a failed call) is read again on the next run. Each page read also leaves its raw LLM answer in `watcher/out/<date>/<source>.llm.json` (followed posts `<source>+1.llm.json`…), beside the page's `.txt` and `.png`: the model's answer before any check, so you can tell a wrong reading from one our checks changed. For an index source (`index: true`) it also follows the new links in the page's main content and logs one line per page followed (CLAUDE.md, "Index sources"); a source's first run only marks the links it finds as seen. Locally it writes its state and log to `watcher/out/state.json` and `watcher/out/log.csv`, so trying it never touches the real ones; only `--run --live` (the GitHub Actions run) writes `watcher/state.json` and `watcher/log.csv`. Delete `watcher/out/` to start over.

Fetching renders each page in a headless Chromium (Playwright), as `KisetsuDoki/1.0`, obeying robots.txt and waiting 5 seconds between pages on the same site. One-time setup on a new PC: `npx playwright install chromium` (about 125 MB). Each source ends as ok, redirect, not-found, empty, blocked or error; `--fetch` saves each page's text and screenshot in `watcher/out/<date>/` (git-ignored) so you can see what the watcher saw (pages followed from an index source as `<source id>+1`, `+2`…), and lists what each index source would do with its links.

A dry run writes nothing. It reads `watcher/state.json` if there is one (each source's last check; for index sources, the links seen); without it, every weekly source counts as due. The cadence rules are in CLAUDE.md ("Check cadence") and the code in `watcher/schedule-checks.ts`.

**LLM reading (stage 4, `watcher/read-pages-llm.ts`).** A changed page's text and screenshot go to an LLM, which returns findings (stage, dates, with the quote each came from); the code checks every text quote is really on the page. The model sits behind one interface (`watcher/llm/`): Gemini for now. It needs an API key: create one in Google AI Studio (aistudio.google.com, "Get API key"), copy `.env.example` to `.env` and paste it there. `.env` is git-ignored, so the key never reaches GitHub; the Actions run will get it from a GitHub secret. `--read <source-id>` tries it on one live source, prints the findings and what a run would propose from them, and writes nothing to data/; on an index source it reads what the next run would follow, or the post you give with `--url`.

**Proposals (stages 5–6, `watcher/make-drafts.ts`, `validate-drafts.ts`, `write-proposals.ts`).** Each finding becomes a draft: a status row (date and `date_basis` from the page, `kind: official`, the source's words in `raw_text`, `detail` such as `3分咲き` or `107本開花（約20%）`) or an edition change (only `from`, `to`, `dates_announced`, `cancelled`, an illumination's `hours`). A draft already in data/ is dropped; one that fails check-data, or that the LLM was unsure of, becomes a flag carrying the row it would have written; the rest are written into data/: rows appended to `statuses.csv`, editions changed in their YAML with every other line left as it was. Date checks on edition changes (a 曜日 that doesn't fit the year, dates already past or copied from another edition, a big shift from last year, no overlap with the plantings' windows) flag but still propose.

**The digest (`watcher/digest.ts`).** Each run ends by writing the digest, the text the watcher PR's description will carry (step 15): everything since the last merge, proposals in two tables (status rows, festival and illumination dates) with the value each replaces, its quotes (text or image) and the page, then the flags by kind and place, then the last run's counts. A local run writes it to `watcher/out/<date>/digest.md` (open it in VS Code's Markdown preview, Ctrl+Shift+V, to see the tables). What it has gathered since the last merge is kept in `watcher/out/digest.json`; delete that file to start the digest over. A proposal you undo with `git restore` drops out of the next run's digest by itself.

**Running the watcher locally: review, undo, keep.** A local run writes its proposals into your working copy of data/, exactly as the GitHub run will on the watcher branch. Start from a clean working tree (`git status` shows nothing) so the run's changes are easy to tell apart.

1. Run it: `npm run watch -- --run`. The end of the output lists each `PROPOSED` change (and its file) and each `FLAG`.
2. Review: `git diff data/` shows exactly what was written. Check each change against its page (the URL is in the output, and the page's text and screenshot are in `watcher/out/<date>/`). `npm run check-data` should still pass; the watcher already checked it.
3. Undo, all of it: `git restore data/`. Just one file: `git restore data/statuses.csv`. To drop one row or fix a value, edit the file by hand.
4. Keep: commit what you want, like any data edit: `git add data/` then `git commit -m "Statuses from the watcher, 1/30"`, then push. The local run's state and log stay in `watcher/out/` (git-ignored), so undoing data/ doesn't make the next local run re-read the same pages; delete `watcher/out/state.json` to start the local state over.

Once the GitHub run exists (A8-15), it does the same on the `watcher` branch and opens a pull request instead; merging it on GitHub is the "keep" step.

**The eval** checks how well a model reads real pages:

```
npm run eval                                   # every case, the default Gemini model
npm run eval -- --model gemini-3.8-flash
npm run eval -- --only hitachi-sakura-banner
npm run eval:collect -- <case> <source-id> <url> [--today YYYY-MM-DD]   # save a page as a case
```

Cases live in `watcher/eval/pages/` (git-ignored: other sites' text and photos stay off the public repo), one folder each with `page.txt`, `page.png` and `case.json`, which holds the expected answers (format in `watcher/eval/cases.ts`). A case marked `"draft": true` has answers no one has checked yet; delete that line once you have. Each case is one LLM call, which counts against the free tier's daily limit. Each case's raw answer goes to `watcher/eval/results/<model>/<case>.json` (git-ignored), replaced by the next run of the same model.

## Photo tool

A page for managing a place's photos: which files from its photo folder are listed in its YAML, their order (the place page's photo strip shows them in this order), `credit`, `license`, and where each photo's 2:1 strip is cut (`focus_y`).

Run this to open the photo tool (starts the dev server and opens localhost:517X/tools/photo-tool/)
```
npm run photo-tool   # 
```

(Or, with `npm run dev` already running, open `/tools/photo-tool/` yourself.)

1. Put the photos in `photos/places/<prefecture>/<municipality>/<place-id>/` (shrink them to about 2000 px on the long side first: they go into git). The tool picks up new files by itself.
2. Pick the place, **Add** each photo, set credit and license (dropdowns of every value already used in `data/`, or **Add…** for a new one; license `own`, for your own photos, has no credit), and click on each photo where its 2:1 strip should sit. The preview shows the strip exactly as the build will cut it.
3. **Save to YAML** rewrites only that place's `photos:` block (the rest of the file stays byte for byte, and the file is re-read at save time, so other edits aren't lost), then runs the data check and shows its result.

**Species tab:** the pin close-up for each species. A species' file must be named after its id (`photos/species/nemophila.jpg` for `nemophila`); the build checks this. Pick the species, **Add** its photo, set license and credit, then drag the circle to move it and its edge handle to resize it: the circle is exactly what the round pin shows, and the small pins beside it are real size in every stage. The `illumination` entry is the one pin photo every illumination uses (previewed as まもなく and 点灯中). Without a crop the build uses the largest centred square (**Use default**). **Save to YAML** rewrites only that species' `pin_photo:` block in `data/species.yaml`.

**New tab:** forms that create a new place file (starts `enabled: false`), a new festival file or a new source (appended to `data/sources.yaml`). Each form is built from the schema in `src/lib/schema.ts`: every field, in the schema's order, including plantings, illuminations, closures and editions (add as many as needed), so a field added to the schema appears with no change to the tool. Photos are left out (Places tab, or by hand). Each field's hint is its comment in the matching file in `data/samples/` (the lines directly above it and any comment at the end of its line), so keep those comments next to their fields. A few fields get pickers: municipality, lat/lng pasted as one, a planting's species, and checklists for place, planting, illumination and festival IDs. Planting, illumination and festival edition IDs left empty are filled in by the naming rules. A new file is written only if the schema accepts it and kept only if the data check then passes; otherwise the file is removed (or sources.yaml put back) and the errors shown. It never edits existing files.

**Source Check tab:** every planting, event (festival) and illumination with the `data/sources.yaml` entries that name its ID: those with no source first, then those with sources (name, link, `vetted`, index, browser). An event counts only a source that lists it in `festival_ids`, not one for its plantings. Disabled places are included and tagged; a checkbox hides them. Saves nothing.

**ID naming rules** (for new IDs; a copy of CLAUDE.md's, which wins if they differ). IDs are permanent once live; place IDs are public (`?place=<id>` in every shared link).

- **Spelling:** Hepburn without macrons, long vowels written once (`kodokan`, `kanko`, `ryujin`); hyphens between words, a proper name as one word (`kairakuen`, `tsukubasan`, `senbako`); の, brackets, 第N回 and years dropped; katakana loanwords in English (`flower-park`, `illumination`, `lightup`).
- **Prefecture and municipality folders:** the name without 県/市/町/村, one word (`hitachiota`, `tsukubamirai`).
- **Place:** its Japanese name, with generic words (国営, 公園, 園, の滝, の丘, の森, 渓谷) dropped while what's left stays recognisable and unique; otherwise keep `park` or put the town first (`kasumigaura-park`, `kawachi-fureai`).
- **Species:** the everyday name, English where that's in common use (`rose`), else romaji (`ume`, `hanamomo`); a species split off another in the list is `<parent>-<modifier>` (`kochia-green`, `sakura-kawazu`).
- **Planting:** `<place-id>-<species-id>`. Where a place has two or more plantings of one species, any with a `species_variety` uses the variety in romaji instead (`itako-ayame-hanashobu`).
- **Illumination:** `<place-id>-illumination`. Its editions have no ID, only `season` (`2026-27`).
- **Festival:** `<where>-<flower>-<type>`: where = the town or place its name gives, else the place ID; the flower as the name says it in Japanese; type `matsuri` for any festival or event, `lightup` for a light-up (`mito-ume-matsuri`, `kairakuen-momiji-lightup`). Editions: `<festival-id>-<year>`.
- **Source:** `<subject>-<kind>`: subject = the place ID when everything it covers is at one place, else the festival ID; kind `status` if it covers a planting, else `event`. Where two would clash, the index one ends in `-news` instead (`heiwa-dori-news`).

An older ID that a later addition puts at odds with a rule keeps its name. `check-data` fails on a planting ID that doesn't start with its place ID or an illumination ID that isn't `<place-id>-…-illumination`; the rest is by eye.

The tool never moves, renames or deletes image files. It only runs under the dev server: `tools/` isn't part of `npm run build`, and the save handler (`tools/photo-tool/server.ts`) exists only in `npm run dev`.

## Logo and name font

- Logo: `src/assets/logo.svg`. After changing it, run `npm run logo` to remake the small copies in `public/logo/` (bar, phone button, favicon, iOS icon) and commit them.
- Name font: Zen Maru Gothic Bold (SIL Open Font License 1.1, free to self-host), cut down to the name's letters (季節どきSeasonDoki) in `src/assets/fonts/`. If the name changes, fetch a new cut from `https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@700&text=<letters>` and save the WOFF2 file it points to.

## Basemap tiles

The map's background (roads, coastline, names) is a Protomaps vector-tile file, `tiles/ibaraki.pmtiles` (about 35 MB, zoom 0–13; zooming in further enlarges the zoom-13 detail). It's committed to git, and git keeps every old version, so only replace it when needed. For the live site it will go on Cloudflare R2 (it's over Cloudflare Pages' 25 MiB per-file limit).

To recreate it, get the `pmtiles` command-line tool from https://github.com/protomaps/go-pmtiles/releases, pick a recent build date from https://build-metadata.protomaps.dev/builds.json, and run:

```
pmtiles extract https://build.protomaps.com/20261125.pmtiles tiles/ibaraki.pmtiles --bbox=139.68,35.73,140.86,36.96 --maxzoom=13
```

Add `--dry-run` first to see the size without downloading. The data is © OpenStreetMap contributors (ODbL): the map must show that attribution.

The tiles have no railways below zoom 12, so the main lines are also copied into `public/rail.geojson`, which the map draws at every zoom. That file is committed too. After downloading a new basemap, refresh it:

```
npm run build-rail
```

The map's label fonts (Noto Sans, OFL) and icons (MIT) are copies of protomaps/basemaps-assets in `public/basemap/`, served from our own site. `public/basemap/README.md` has the source commit and how to update them.

## Test site (GitHub Pages)

For testing only: https://japansnackuncle.github.io/FloraMap/. Every push to `main` rebuilds it (`.github/workflows/pages.yml`). Like any production build it has no debug date bar, so it shows today's status. The map is at `/map/` (https://japansnackuncle.github.io/FloraMap/map/); the root is the front page. A second copy with the debug date bar is at https://japansnackuncle.github.io/FloraMap/debug/map/ (built with `VITE_DEBUG=true`; it shares the main copy's tiles). Real production builds never set `VITE_DEBUG`.

One-time setup on GitHub: Settings → Pages → Build and deployment → Source: "GitHub Actions". Then push to `main`, or run the workflow by hand: Actions → Test site (GitHub Pages) → Run workflow.

## Deploy (Cloudflare Pages)

Connect the GitHub repo in the Cloudflare dashboard (Workers & Pages → Create → Pages → Connect to Git) with:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Framework preset | None (or Vite) |
| Build command | `npm run build` |
| Build output directory | `dist` |

Node version comes from `.node-version`. Every push to `main` deploys; other branches get preview URLs.
