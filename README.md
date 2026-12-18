# SHADOW // AI OS

A local-first **Screen** for the MAPS framework (**M**emory, **A**gent, **P**ulse, **S**creen).

Your notes stay as plain Markdown and YAML files in a folder. SHADOW reads that folder, draws it as a live graph you can explore in six views, and writes your edits back to the same files. Agents (Claude Code) and you both work on those files. Clearing your browser loses nothing, because nothing important lives in the browser.

```
Memory  →  workspace/            Markdown notes with frontmatter, one folder per domain
Agent   →  CLAUDE.md             rules every agent reads first
Pulse   →  routines.yaml         scheduled routines
           pulse/needs-human-check.yaml   what routines propose; only you close items
           pulse/runs.yaml       append-only run log
Screen  →  this app
```

---

## 1. Run it locally

You need **Node.js 20 or newer** (`node -v` to check).

```bash
git clone https://github.com/MrGteachPhysics/MrGteachPhysics.github.io-MirageOS shadow-os
```

```bash
cd shadow-os
```

```bash
npm install
```

```bash
npm run dev
```

Open **http://127.0.0.1:3333**. It starts on the bundled starter workspace in `./workspace`, so the screen is populated on the first run.

For a faster production build:

```bash
npm run build && npm start
```

The server listens on `127.0.0.1` only, because its API writes files. Don't expose it to a network.

---

## 2. Point it at your real notes folder

There are three sources. Switch between them in **FILES → DISK / OPEN FOLDER / SAMPLE**, or type `source disk`, `source folder` or `source sample` in the command bar.

### A. Disk (recommended): the server reads your folder

1. Find the absolute path of your notes folder, for example `/Users/you/Notes/shadow` or `C:\Users\you\Notes\shadow`.
2. Create a file called `.env.local` in the project root containing:

   ```
   WORKSPACE_DIR=/Users/you/Notes/shadow
   ```

   `~` works too: `WORKSPACE_DIR=~/Notes/shadow`.
3. Restart `npm run dev`. The bottom-right status shows **DISK** and your path.
4. Edit a file in any editor (VS Code, Obsidian, vim). SHADOW notices within about 3 seconds and redraws. Saves made in SHADOW land in the same file.

Optional: set `WORKSPACE_READONLY=1` in `.env.local` to make SHADOW view-only.

### B. Open folder: the browser reads it directly (Chrome, Edge, Arc)

Click **FILES → OPEN FOLDER** and pick your folder. The browser asks for read and write permission. No server-side configuration is needed. This also works on the hosted GitHub Pages copy (section 7). Firefox and Safari don't support this API, so use option A there.

### C. Sample

This is the bundled starter workspace. Edits stay in the current tab only, and the HUD says so.

### Does your existing folder need restructuring?

No. Any folder of `.md` files works. SHADOW infers what it can:

| What | How SHADOW decides |
|---|---|
| **id** | `id:` in frontmatter, otherwise the file name (`vectors-dot-cross.md` → `vectors-dot-cross`). `_index.md` takes its folder's name. |
| **domain** | `domain:` in frontmatter, otherwise the first folder whose name matches a domain or alias (`physics/`, `math/` → physics-math; `research/`, `languages/` → knowledge; `hardware/`, `projects/` → engineering; `ops/` → systems; `fitness/`, `bjj/` → training; `art/`, `reading/` → creative). Anything else goes to **core**. |
| **type** | `type:` in frontmatter, otherwise: `CLAUDE.md`, `MAP.md`, `_index.md`, `index.md` and `README.md` are **map-root**; files in `logs/`, `journal/` or with a date in the name are **log**; files in `skills/`, `methods/`, `drills/` or `checklists/` are **skill**; files in `projects/` are **project**; everything else is **note**. |
| **links** | `links: [a, b]` in frontmatter, `[[wikilinks]]` (also `[[id|alias]]` and `[[id#heading]]`), and relative `[text](other.md)` links. Links inside code spans are ignored. |
| **updated** | `updated:` (or `date:`) in frontmatter, otherwise the file's modification time. |

If your folder names don't match, add a `shadow.yaml` at the root:

```yaml
domains:
  "School": knowledge
  "Physics 101": physics-math
  "Gym": training
```

The full frontmatter shape SHADOW writes for new notes:

```yaml
---
id: dot-product-proofs
title: "Dot product proofs"
type: note            # map-root | note | skill | routine | project | log
domain: physics-math  # knowledge | physics-math | engineering | systems | training | creative | core
updated: 2026-12-17
summary: "One line shown in the inspector and tooltips."
links: [physics-math, vectors-dot-cross]
---
```

To start a fresh workspace in your own folder, copy `workspace/` there and edit it.

---

## 3. Using it

### Views (keys 1–6)

| View | What it shows |
|---|---|
| **RINGS** | Concentric rings by node type (hub → map-roots → projects → skills → notes → logs → routines), one sector per domain |
| **CIRCLE** | Every node on one ring, ordered by domain, links drawn as chords through the middle |
| **AREAS** | One cluster per domain around its hub note |
| **LINKS** | Force-directed: what is actually connected to what |
| **TIMELINE** | One lane per domain, x = last updated, amber line = now |
| **3D ORBIT** | Domains as regions of a sphere, routines on an outer orbit. Drag to rotate, shift-drag to pan |

Click a **node** to highlight everything it links to and everything that links to it. The inspector shows the path, summary, last-updated time, dependencies and rendered content. Click a **line** to inspect that link. Dashed red nodes are **broken links**: the target file doesn't exist. Select one and press **CREATE** to write the missing file.

### Inspector actions (they write files)

- **EDIT FILE** opens the raw editor. `Ctrl/⌘+S` writes to disk.
- **ADD LINK** adds the target id to this note's `links:` frontmatter.
- **LINKED NOTE** creates a new note in the same domain, linked both ways.

### Pulse panel (`P`)

- **Needs human check**: items that routines appended to `pulse/needs-human-check.yaml`. **DONE**, **DISMISS** and **REOPEN** rewrite that file and keep its comments.
- **Routines** from `routines.yaml`, with schedule, next run, a 14-day run strip from `pulse/runs.yaml`, and what each one reads and writes.
  - `action: map-check` is built in. **RUN NOW** finds broken links, orphan notes and missing frontmatter, appends new findings to the queue (no duplicates) and logs the run.
  - `action: agent` routines run in Claude Code. **COPY CLAUDE COMMAND** copies `claude -p "<prompt>"`. Run it from your workspace folder; the agent writes to the files listed, and SHADOW picks the changes up.

### Files panel (`E`)

Shows the raw workspace tree: Markdown, YAML and JSON with line numbers. You can edit any file here, including `routines.yaml`.

### Command bar (`/`)

```
view orbit                 focus physics          focus all
type log                   open esp32-s3-wearable open routines
find derivation            new training Guard passing drills
link bjj-notes ref-vinland-saga                   run map-check
source folder              labels · motion · dock · fit · clear · help
trip <brief>               ret leuvehaven         mission
```

Plain text without a command searches and jumps to the best match. `Tab` completes, `↑`/`↓` walk through history, and `Esc` clears.

### Keys

`/` command · `⌘K`/`Ctrl+K` search · `1`–`6` views · `7` mission · `L` labels · `M` motion · `F` fit · `I` inspect · `P` pulse · `E` files · `]` dock · `+`/`-` zoom · `?` help · `Esc` clear selection, then filters

Motion turns off automatically when your system has *reduce motion* set.

---

## 4. MISSION: transit dispatch

Press **7**, click **MISSION** in the view bar, or type `mission`. Paste a trip brief and MISSION plans the morning backwards from your leave time. It shows a countdown, the route on a dark OpenStreetMap map, and live RET departures for your stops. Nothing in it needs an API key.

### 4.1 Plan a trip

Type a brief in the command bar after `trip` (also `route` or `schedule`), or paste it into the **BRIEF** box and press **PLAN**:

```
trip Going to Cologne tomorrow. Must leave the house by 06:55. Get up, shower 10 min,
take the bus, transfer to the metro, walk, and reach Leuvehaven. FlixBus to Cologne at 07:50 (3h 10).
```

The parser picks out:

- the date: today, tomorrow, a weekday, `19 dec` or `2026-12-19`
- the hard time: *leave by* or *arrive by*
- prep blocks: wake, shower, breakfast, and similar
- legs in order: walk, bus, tram, metro, train or coach, with line numbers, durations and fixed departures
- places and notes

It then works backwards from the hard time and builds the timeline:

```
WAKE → prep blocks → BUFFER → LEAVE → walk → bus → transfer → metro → walk → (wait) → coach → ETA
```

Each block has ± steppers, and the readouts change date, leave by and arrive by. **EDIT** opens the full editor, where you can add, remove or retype prep blocks and legs. Every change recalculates the whole plan and saves it to a file.

Countdown states: **UPCOMING** → **BUFFER** → **GO NOW** → **LATE**. Press **I LEFT** to switch to **EN ROUTE**. Then each leg shows NOW, and the active waypoint gets a target lock.

### 4.2 Files it writes (file-first)

| File | What |
|---|---|
| `systems/transit/transit.yaml` | Profile: home address, default buffer, saved stops (OVAPI code, walk minutes, line filter, coordinates) and `places:`, the coordinates found for each place name |
| `systems/transit/trips/<date>-<slug>.md` | One note per trip. A `trip:` block in frontmatter (machine-readable) and a regenerated Markdown body (timeline table, Google Maps links, warnings, notes, original brief) that links to `[[transit-log]]` |

Trips show up in the graph like any other log note. On the **SAMPLE** source they live in the tab only. Use **DISK** or **OPEN FOLDER** to keep them. The map tiles choice and the proxy URL in **CONFIG** go to `localStorage`, never to files.

### 4.3 Map (OpenStreetMap, no key)

| Part | Service | Notes |
|---|---|---|
| Map | [Leaflet](https://leafletjs.com) + OpenStreetMap's own tiles, turned into a dark tactical chart with a CSS filter | Free for light personal use under the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/). Keep the attribution visible. **CONFIG → MAP TILES** switches to the standard colors, or to any `https://…/{z}/{x}/{y}.png` tile URL you have access to. |
| Places | [Nominatim](https://nominatim.org) | Turns place names and your address into coordinates. Max 1 search a second, search on submit only (no search-as-you-type), per its usage policy. |
| Route lines | [OSRM](https://project-osrm.org) on `routing.openstreetmap.de` | Walking, cycling and road routes with distance and time. |

How it fills in:

1. **Home.** In **CONFIG**, type your address and press **FIND**, then pick the right result.
2. **Stops.** Stops you link on the RET board already have coordinates from OVAPI. A leg that ends at a saved stop's name, or a ride pinned to a saved stop in **EDIT**, uses them.
3. **Other places** (Leuvehaven, Cologne, …). A new plan looks them up once on its own; **LOCATE** in the ROUTE panel does it again for anything still missing. If a place lands in the wrong spot, press **FIX**, search it another way (add the street or town) and pick the right result. **FORGET** drops it.

Everything found is saved under `places:` in `transit.yaml`, so each name is searched only once.

Then the route draws itself:
- walks are dotted
- cycling is green
- buses and coaches follow the roads
- tram, metro and train are dashed straight lines between stops (OSRM has no public transport)
- the leg you're on is amber
- waypoints get target-lock reticles

The panel lists each stretch with its OSRM distance and time. **USE OSRM TIMES** copies the real walking, cycling and driving times into those legs. Ride times stay yours, or come from the RET board.

Each stretch also keeps a plain `google.com/maps/dir/…` link. It's a normal link that opens Google Maps transit directions, with no key or account needed.

When you run `npm run dev`, place searches and route lines go through the app's `/api/geo` route. It adds a proper User-Agent, keeps searches to one a second and caches results. On GitHub Pages the browser calls Nominatim and OSRM directly; both allow that.

### 4.4 Live RET departures (OVAPI)

The **LIVE RET** board reads `v0.ovapi.nl`, which needs no key. It shows each departure's line, destination, planned and expected time, and delay (**ON TIME**, **+3**, **CANCEL**). It also shows minutes until departure. Rows you can no longer reach on foot show **MISS**, and the first one you can still catch shows **NEXT**. The board refreshes automatically every 30 s while the tab is open. **REFRESH** fetches it straight away.

- **Add a stop.** Use **ADD STOP** and search by name (for example `Leuvehaven`), or type `ret leuvehaven`. You can also edit a saved stop and **LINK STOP**. The stop is saved with its OVAPI stop-area code, the walk time from home and an optional line filter (`32, A`).
- **Pair with legs.** A bus, tram or metro leg shows the live departure for its line at the stop you picked in **EDIT** (or at any saved stop that lists that line).
- **CORS.** OVAPI sends no CORS headers, and its HTTPS certificate is issued for a different name (`de.ovapi.nl`). Only its plain `http://` address works, so browsers can't call it directly.
  - Locally, the built-in proxy `/api/ret` makes the call. Nothing to set up.
  - On **GitHub Pages**, deploy `scripts/ovapi-proxy-worker.js` as a free Cloudflare Worker:

    ```bash
    npx wrangler deploy scripts/ovapi-proxy-worker.js --name ovapi-proxy --compatibility-date 2026-12-01
    ```

    Then paste the worker URL into **CONFIG → OVAPI PROXY URL**. You can also set it as the repo variable `OVAPI_PROXY_URL` (Settings → Secrets and variables → Actions → Variables) so every Pages build includes it. The worker forwards only the two read-only OVAPI paths. It fetches OVAPI over `http://` and serves it to your page over HTTPS. Set the Worker variable `ALLOW_ORIGIN` to your Pages origin to stop other sites using it.
- **Licence.** OVAPI data is GOVI open data and must not be stored for more than 30 minutes. MISSION caches passes for 15 s and keeps no departures in files.

Use the plan and the map ahead of time, and the RET board for live times on the day.

### 4.5 Motion

The tab boots in about 600 ms: border segments snap in, telemetry decodes from hex, and a radar sweep crosses the gauge. The countdown ring counter-rotates, and it tightens and pulses as the state moves toward **GO NOW**. Routes draw themselves in, active waypoints get target-lock reticles, and the RET board shows a radar sweep while it fetches. All motion uses transform and opacity only. **M** or the **MOTION** toggle turns it off, and it is also off when your system has *reduce motion* set.

---

## 5. Routines: the format

```yaml
routines:
  - id: nightly-map-check
    title: Nightly Broken-Link / Map Check
    schedule: "30 23 * * *"      # 5-field cron (minute hour * * weekday), or any text like "before each deep block"
    action: map-check            # map-check (built in) | agent (Claude Code)
    reads: ["**/*.md"]
    writes: [pulse/needs-human-check.yaml, pulse/runs.yaml]
    prompt: >
      What the agent should do.
```

SHADOW is a screen, not a scheduler: it displays the schedule and the next run time. To fire agent routines on a clock, use Claude Code scheduled tasks, cron or launchd with the copied `claude -p` command, run from your workspace folder. Routine nodes link to the files they read and write, so you can see in the graph what each one touches.

Queue item shape (agents append, only you close):

```yaml
items:
  - id: q-0412
    routine: nightly-map-check
    created: 2026-12-16T23:30
    kind: broken-link          # broken-link | orphan | frontmatter | plan-change | task | gap | anything
    target: physics-math/vectors-dot-cross.md
    proposal: "[[dot-product-proofs]] has no target. Create a stub, or remove the link?"
    status: open               # open | done | dismissed
```

---

## 6. Architecture

```
app/
  page.tsx, layout.tsx         Next.js App Router shell (fonts self-hosted via @fontsource)
  api/workspace/route.ts       GET: list workspace files (+ ?sig=1 cheap change signature)
  api/file/route.ts            PUT: write one file (path-guarded, .md/.yaml/.yml/.json only, atomic rename)
  api/ret/route.ts             GET: OVAPI proxy (whitelisted /tpc and /stopareacode paths, 15 s cache, stop search)
  api/geo/route.ts             GET: Nominatim search and OSRM routes (User-Agent, 1 search/s, cache)
  api/transit/config/route.ts  GET: tells MISSION the server routes exist (+ optional OVAPI proxy URL)
  mission.css                  MISSION tab styles and motion (transform/opacity only)
components/
  Shadow.tsx                   state, keyboard, command execution, HUD chrome
  Inspector.tsx PulsePanel.tsx FilesPanel.tsx FileEditor.tsx Markdown.tsx Icons.tsx
  mission/                     Mission (tab shell, state, autosave), Gauge (countdown ring), Timeline,
                               RouteSchematic, TacticalMap (Leaflet + OSM, reticles), RetBoard, fx (roll, decode, pulse)
lib/
  parse.ts                     pure: files → graph (nodes, edges, ghosts), routines, queue, runs; map check; YAML edits
  layouts.ts                   the six layouts (deterministic; force layout for LINKS)
  engine.ts                    Canvas 2D renderer + input: tweened view morphs, hit-testing, 3D projection
  source.ts                    sources: disk (API), folder (File System Access), sample (bundled) + live polling
  commands.ts                  command-bar grammar
  server/fsWorkspace.ts        disk access, kept on the server
  transit/                     parse.ts (brief → trip), schedule.ts (backward plan, statuses, deep links),
                               store.ts (trip/profile files), ovapi.ts, geo.ts (Nominatim, OSRM, place lookup), config.ts
scripts/ovapi-proxy-worker.js  optional Cloudflare Worker: OVAPI CORS proxy for the GitHub Pages copy
scripts/snapshot-workspace.mjs workspace/ → lib/sample-workspace.json (runs before dev/build)
workspace/                     starter data
```

- **Files are the truth.** The client holds the raw files it read, rebuilds the graph from them with `buildWorkspace(files)`, and after every write reads them again.
- **Rendering.** A single `<canvas>` draws every view. The renderer redraws only when something changes, unless motion is on. View changes morph node positions over 260 ms with an exponential ease-out. It holds 60 fps with well over 1,000 nodes.
- **Dependencies.** Next, React, `yaml`, Leaflet (MISSION map only, loaded on demand) and two self-hosted fonts. No UI kit, chart library or graph library.

---

## 7. Hosted copy (GitHub Pages, optional)

`.github/workflows/pages.yml` builds a server-less copy on every push to `main`. It has the sample workspace, and **OPEN FOLDER** lets you read and write a real folder from Chrome, Edge or Arc. To turn it on once, open the repo's **Settings → Pages → Source** and choose **GitHub Actions**. The site then appears at `https://mrgteachphysics.github.io/MrGteachPhysics.github.io-MirageOS/`.

Note that this repository is **public**, so `workspace/` (the starter data) is public too. Keep your real notes in their own folder and point SHADOW at it (section 2). Don't commit them here.

---

## 8. Troubleshooting

| Symptom | Fix |
|---|---|
| Status shows **SAMPLE** and an error says the disk source is unavailable | `WORKSPACE_DIR` points to a missing folder, or the server isn't running. Check the path in `.env.local` and restart. |
| Edits in my editor don't show up | Wait about 3 s; polling pauses while the tab is hidden. Files over 1 MB, hidden folders, `node_modules` and `.obsidian` are skipped. |
| A note is in the wrong domain | Add `domain:` to its frontmatter, or map its folder in `shadow.yaml`. |
| "OPEN FOLDER" does nothing | You're on Firefox or Safari. Use Chrome, Edge or Arc, or use the disk source. |
| Parse problems | The inspector's empty state lists YAML errors with file names under **PARSE PROBLEMS**. |
| RET board says **OVAPI blocked from this page** | You're on a server-less copy. Set **CONFIG → OVAPI PROXY URL** (section 4.4), or run `npm run dev`. |
| RET board says **OVAPI does not know this code** | The stop code is wrong or no longer used. Edit the stop and use **RE-LINK** to search again. |
| A place is in the wrong spot on the map | Press **FIX** next to it in the ROUTE panel and search with the street or town added (section 4.3). |
| Map is blank but lines and reticles show | The tile server is unreachable or blocked. Switch **CONFIG → MAP TILES**. |
