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

Click **FILES → OPEN FOLDER** and pick your folder. The browser asks for read and write permission. No server-side configuration is needed. This also works on the hosted GitHub Pages copy (section 6). Firefox and Safari don't support this API, so use option A there.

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
```

Plain text without a command searches and jumps to the best match. `Tab` completes, `↑`/`↓` walk through history, and `Esc` clears.

### Keys

`/` command · `⌘K`/`Ctrl+K` search · `1`–`6` views · `L` labels · `M` motion · `F` fit · `I` inspect · `P` pulse · `E` files · `]` dock · `+`/`-` zoom · `?` help · `Esc` clear selection, then filters

Motion turns off automatically when your system has *reduce motion* set.

---

## 4. Routines: the format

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

## 5. Architecture

```
app/
  page.tsx, layout.tsx         Next.js App Router shell (fonts self-hosted via @fontsource)
  api/workspace/route.ts       GET: list workspace files (+ ?sig=1 cheap change signature)
  api/file/route.ts            PUT: write one file (path-guarded, .md/.yaml/.yml/.json only, atomic rename)
components/
  Shadow.tsx                   state, keyboard, command execution, HUD chrome
  Inspector.tsx PulsePanel.tsx FilesPanel.tsx FileEditor.tsx Markdown.tsx Icons.tsx
lib/
  parse.ts                     pure: files → graph (nodes, edges, ghosts), routines, queue, runs; map check; YAML edits
  layouts.ts                   the six layouts (deterministic; force layout for LINKS)
  engine.ts                    Canvas 2D renderer + input: tweened view morphs, hit-testing, 3D projection
  source.ts                    sources: disk (API), folder (File System Access), sample (bundled) + live polling
  commands.ts                  command-bar grammar
  server/fsWorkspace.ts        disk access, kept on the server
scripts/snapshot-workspace.mjs workspace/ → lib/sample-workspace.json (runs before dev/build)
workspace/                     starter data
```

- **Files are the truth.** The client holds the raw files it read, rebuilds the graph from them with `buildWorkspace(files)`, and after every write reads them again.
- **Rendering.** A single `<canvas>` draws every view. The renderer redraws only when something changes, unless motion is on. View changes morph node positions over 260 ms with an exponential ease-out. It holds 60 fps with well over 1,000 nodes.
- **Dependencies.** Next, React, `yaml` and two self-hosted fonts. No UI kit, chart library or graph library.

---

## 6. Hosted copy (GitHub Pages, optional)

`.github/workflows/pages.yml` builds a server-less copy on every push to `main`. It has the sample workspace, and **OPEN FOLDER** lets you read and write a real folder from Chrome, Edge or Arc. To turn it on once, open the repo's **Settings → Pages → Source** and choose **GitHub Actions**. The site then appears at `https://mrgteachphysics.github.io/MrGteachPhysics.github.io-MirageOS/`.

Note that this repository is **public**, so `workspace/` (the starter data) is public too. Keep your real notes in their own folder and point SHADOW at it (section 2). Don't commit them here.

---

## 7. Troubleshooting

| Symptom | Fix |
|---|---|
| Status shows **SAMPLE** and an error says the disk source is unavailable | `WORKSPACE_DIR` points to a missing folder, or the server isn't running. Check the path in `.env.local` and restart. |
| Edits in my editor don't show up | Wait about 3 s; polling pauses while the tab is hidden. Files over 1 MB, hidden folders, `node_modules` and `.obsidian` are skipped. |
| A note is in the wrong domain | Add `domain:` to its frontmatter, or map its folder in `shadow.yaml`. |
| "OPEN FOLDER" does nothing | You're on Firefox or Safari. Use Chrome, Edge or Arc, or use the disk source. |
| Parse problems | The inspector's empty state lists YAML errors with file names under **PARSE PROBLEMS**. |
