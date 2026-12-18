---
name: SHADOW // AI OS
description: Tactical HUD over a plain folder of Markdown and YAML; one live graph, six views.
colors:
  obsidian: "#07090b"
  panel: "#0a0e11"
  raised: "#0f151a"
  pressed: "#142028"
  hairline: "#1b2831"
  hairline-strong: "#27414e"
  ink: "#e6f0f4"
  ink-secondary: "#a3b7c3"
  ink-muted: "#71889a"
  signal-cyan: "#4fd2ee"
  signal-amber: "#f4b740"
  signal-emerald: "#3fe0a0"
  alarm-red: "#ff5a4a"
  domain-knowledge: "#4fd2ee"
  domain-physics-math: "#f4b740"
  domain-engineering: "#3fe0a0"
  domain-systems: "#9fb6cc"
  domain-training: "#ff7150"
  domain-creative: "#ff8fbd"
  domain-core: "#e8f1f5"
typography:
  wordmark:
    fontFamily: "Chakra Petch, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    letterSpacing: "0.22em"
  title:
    fontFamily: "Chakra Petch, ui-sans-serif, system-ui, sans-serif"
    fontSize: "21px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.01em"
  body:
    fontFamily: "Chakra Petch, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.45
  label-caps:
    fontFamily: "Chakra Petch, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    letterSpacing: "0.14em"
  readout:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.6
    fontFeature: "'zero' 1, 'tnum' 1"
  readout-small:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "10.5px"
    fontWeight: 500
    letterSpacing: "0.08em"
rounded:
  none: "0px"
spacing:
  hair: "3px"
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.label-caps}"
    rounded: "{rounded.none}"
    height: "28px"
    padding: "0 11px"
  button-hover:
    textColor: "{colors.ink}"
  button-primary:
    backgroundColor: "{colors.signal-cyan}"
    textColor: "{colors.obsidian}"
    rounded: "{rounded.none}"
    height: "28px"
    padding: "0 11px"
  view-tab:
    textColor: "{colors.ink-secondary}"
    typography: "{typography.label-caps}"
    padding: "0 14px"
  view-tab-active:
    backgroundColor: "{colors.signal-amber}"
    textColor: "{colors.panel}"
  chip:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.readout}"
    rounded: "{rounded.none}"
    height: "26px"
    padding: "0 9px"
  field:
    backgroundColor: "{colors.obsidian}"
    textColor: "{colors.ink}"
    typography: "{typography.readout}"
    rounded: "{rounded.none}"
    height: "30px"
    padding: "0 9px"
---

# Design System: SHADOW // AI OS

## Overview

**Creative North Star: "The Instrument Panel"** *(named from the owner's brief, not confirmed in conversation)*

SHADOW is an instrument over a real folder, not a dashboard of cards. One canvas carries the whole workspace. Everything around it (top HUD, filter strip, dock, command line) is a thin bezel of 1px hairlines on an obsidian ground, so the graph is the brightest thing on screen. Color is telemetry: it appears only where it says something, such as a domain, a state or the current selection.

The ground has texture without decoration: a hex lattice at about 5% opacity and faint 3px scanlines over flat obsidian. Labels are squared-off caps from Chakra Petch; every number, path, id and timestamp is JetBrains Mono with tabular, slashed-zero figures. Motion is mechanical and brief: views morph in 260ms with an exponential ease-out, the hub's arc rings turn slowly, and nothing bounces. Every motion has a job: the opening reveal fans nodes out from the hub once per load, the selection reticle locks on in 220ms, a packet runs along highlighted links to show which way each dependency points, and a node that changed on disk sends out an amber sonar ping. A scan arm sweeps the RINGS view and the timeline's NOW line marches, both only while the motion toggle is on.

The owner's brief rejects generic SaaS cards, rounded pastel badges, bouncy drop shadows and purple/indigo gradients.

**Key Characteristics:**
- Obsidian ground, hairline structure, zero corner radius.
- Domain inks used only on data (nodes, chips, swatches, bars), never as decoration.
- Amber marks "active" (current view, toggles on, the hub, NOW); cyan marks "action and focus".
- Two voices: geometric caps for labels, monospace for readouts.
- One canvas, six layouts, animated morphs between them.

## Colors

The palette is restrained: a three-step obsidian neutral stack, two hairline weights, and six domain inks that light up the data.

### Primary
- **Signal Amber** (#f4b740): the active state. Current view tab (filled), toggles that are on, the CLAUDE.md hub, the timeline's NOW line, the text caret.
- **Signal Cyan** (#4fd2ee): action and focus. Primary buttons, focus rings, links and paths, the active dock tab's underline, and the hub's inner arc ring. It doubles as the knowledge domain ink.

### Secondary
- **Signal Emerald** (#3fe0a0): success and health. OK runs, DONE buttons, the DISK source badge and the prompt.
- **Alarm Red** (#ff5a4a): broken links, missing files and errors. Always paired with a dashed stroke or a warning icon, never used by itself.

### Domain inks
Knowledge cyan (#4fd2ee), Physics & Math amber (#f4b740), Engineering emerald (#3fe0a0), Systems steel (#9fb6cc), Training ember (#ff7150), Creative rose (#ff8fbd), Core frost (#e8f1f5).

### Neutral
- **Obsidian** (#07090b): page ground and input wells.
- **Panel** (#0a0e11): dock, chips and buttons.
- **Raised** (#0f151a): hover rows and the active dock tab.
- **Pressed** (#142028): the pressed state for buttons.
- **Hairline** (#1b2831) / **Hairline Strong** (#27414e): structure and control borders.
- **Ink** (#e6f0f4) / **Ink Secondary** (#a3b7c3) / **Ink Muted** (#71889a): text in three steps. Muted still reaches 4.5:1 on obsidian.

### Named Rules
**The Telemetry Rule.** A domain ink appears only on something that belongs to that domain: a node, chip swatch, bar or lane label. If removing the color would lose no information, the color must go.

**The Amber Means Now Rule.** Amber is reserved for the current state: the active view, toggles that are on, the hub and NOW. Never use it for a static label.

## Typography

**UI Font:** Chakra Petch (self-hosted via @fontsource, weights 500, 600 and 700). Squared terminals give a tactical voice without being a costume.
**Readout Font:** JetBrains Mono (400, 500 and 700), with the `zero` feature and tabular figures, for data, paths, ids, counts and code.

### Hierarchy
- **Wordmark** (700, 15px, +0.22em): "SHADOW" only.
- **Title** (600, 21px/1.2, balanced wrap): the inspector's node title.
- **Body** (500, 13px/1.45): summaries, queue proposals and rendered Markdown (capped at 70ch).
- **Label Caps** (600, 11–12px, +0.14–0.18em, uppercase): view tabs, dock tabs, section headers and buttons.
- **Readout** (500, 11.5–12.5px, mono): counters, chips, paths, timestamps, the command line and the raw file view.
- **Readout Small** (500, 9–10.5px, +0.08em, mono): key/value labels, canvas ring rulers and run-strip axes.

### Named Rules
**The Two Voices Rule.** If it can be counted, copied or typed, it is mono. If it names a place in the interface, it is Chakra Petch caps. Prose is Chakra Petch in sentence case.

## Layout

The page is a fixed full-viewport grid: a 46px top HUD, the stage, and a 42px command bar. A 392px dock sits on the right and can be closed with `]`. The stage canvas fills its cell. The filter strip floats at the top left, and the view readout sits at the bottom left. The camera fit keeps 122px clear at the top for the strip, 34px at the bottom, and 24px of margin at the sides (150px at the top and 64px at the sides on phones).

Spacing steps are 3, 6, 8, 12, 16 and 24px. Panels use 16–18px of inner padding, and controls in a row are 6–8px apart.

Breakpoints:
- 1540px: the "// AI OS" suffix is hidden, tabs tighten and the search field narrows.
- 1360px: the HUD buttons become icon-only.
- 1180px: the counters are hidden.
- 980px: the dock becomes a bottom sheet over the stage, 58vh tall and closed on load.
- 640px: the search field, the type-filter row and the prompt are hidden.

## Elevation & Depth

Depth is tonal, not shadowed. Layers step up from Obsidian to Panel, Raised and Pressed, and each layer is separated by a hairline. The only shadows are inset 1px rings that mark a selected tree row and the command line's focus underline. Floating layers (help, suggestions, tooltip) use 94–98% opaque Panel and a Hairline Strong border.

### Named Rules
**The No Lift Rule.** Nothing floats on a drop shadow. When a layer needs to read as above another, it gets a darker or more opaque fill and a stronger hairline.

## Shapes

Every corner is square (0px radius). The one shaped silhouette is a 9px chamfer (the notch) on the help overlay and the canvas tooltip. Node shapes encode type: hexagon = map-root, filled circle = note, diamond = skill, framed square = project, triangle = log, concentric rings = routine, dashed red circle = missing file. The selection reticle is four 5px corner brackets.

## Components

**View tabs**: a segmented row of full-height cells divided by hairlines. At rest they are Ink Secondary caps with a small mono key hint. Hover fills with Raised. Active fills with Signal Amber, with obsidian text.

**Buttons**: 28px (24px small), square, a Hairline Strong border, Panel fill and Label Caps.
- Hover: Ink text and an Ink Muted border.
- Active: Pressed fill.
- On: a cyan border and cyan text.
- Primary: Signal Cyan fill with obsidian text.
- OK: an emerald outline that fills with emerald on hover.
- Disabled: 45% opacity.

**HUD toggles**: mono, lowercase and 28px. When on, they get an amber border, amber text and an 8% amber wash.

**Chips (filters)**: 26px, mono, square, with an 8px domain swatch and a muted count. Selected chips take a domain-color border and a 12% domain tint. The broken-link chip is red and can't be clicked.

**Fields**: a 30px obsidian well with a Hairline Strong border that turns cyan on focus, mono text and an amber caret.

**Dock**: tabs with a 2px cyan underline on the active one, an amber count badge on PULSE, and an independently scrolling body.

**Queue item**: a bordered Panel block. Kind is in mono caps, colored by kind (red for broken-link and orphan, cyan for gap, emerald for task, amber otherwise). Then the proposal in body text, the target path as a link, and right-aligned DONE/DISMISS buttons.

**Run strip** (signature): a 14-cell grid, one cell per day. Emerald = ok, amber = flagged, steel = skipped, red = failed, and an empty hairline cell = no run.

**Command line** (signature): an emerald `shadow:~❯` prompt and a mono input with an amber caret. Suggestions open upward with a TAB hint, the status line is colored by tone, and source, sync time and clock sit to the right.

**Graph canvas** (signature): the hub has three counter-rotating rings (cyan arcs, a cyan tick ring and amber segments). Edges are steel at 17%. Highlighted edges take the source domain's ink at 95%, with a direction chevron. Labels avoid collisions and point away from the centre in RINGS and CIRCLE.

## Do's and Don'ts

### Do:
- **Do** keep every corner at 0px. The chamfer is only for floating overlays.
- **Do** set every number, path, id and timestamp in JetBrains Mono with tabular figures.
- **Do** use amber only for "active/now" and cyan only for "action/focus".
- **Do** separate layers with hairlines (#1b2831 for structure, #27414e for controls) and tonal steps.
- **Do** keep view morphs and camera moves at 260–320ms with an exponential ease-out, and stop them when *reduce motion* is set.
- **Do** give every animation a job (reveal, lock-on, direction, change). Ambient loops stop with the motion toggle. Keyboard-driven UI (dock tabs, command bar, view keys) never animates, and the bezel entrance plays only on first paint.
- **Do** keep a still, fading version of change pings under *reduce motion*: they carry information, the movement doesn't.
- **Do** write every change to a file. The UI never holds state that the folder doesn't.

### Don't:
- **Don't** use rounded pastel badges, SaaS card grids or bouncy drop shadows (owner's brief).
- **Don't** use purple or indigo gradients, or gradients of any kind on surfaces or text (owner's brief).
- **Don't** put a label above a heading. Type and domain metadata goes on a line below the title.
- **Don't** use Unicode glyphs or emoji as icons. Icons come from `components/Icons.tsx`: 16px grid, 1.5 stroke, square caps.
- **Don't** apply a domain ink to anything that doesn't belong to that domain.
