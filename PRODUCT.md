# Product

<!-- impeccable:product-schema 1 -->

> Facts below come from the owner's written brief (2026-12-17). Items marked *(inferred)* were not confirmed in conversation.

## Platform

web

## Stack
delegated: Next.js (App Router) + React + TypeScript, hand-authored CSS with custom properties, a single Canvas 2D graph engine, `yaml` for parsing. Chosen for zero runtime dependencies beyond the framework and for 60fps rendering of ~100–1000 nodes without a WebGL toolchain. Tailwind was offered as an option in the brief and not used: the HUD's tokens are bespoke and a utility layer added nothing.

## Users
One person: the owner. A self-directed learner-engineer-athlete who runs their life as a file-based operating system. They open SHADOW at the start of a deep-work block, between training sessions, and at evening shutdown to see what exists, what changed, what is broken, and what a routine wants them to check.

## Product Purpose
A local-first "Screen" for the MAPS framework (Memory, Agent, Pulse, Screen). Files on disk (Markdown with frontmatter, YAML routines, a human-check queue) are the source of truth; the app reads them, draws them as a navigable graph, and writes edits back to the same files. Success: the owner can find any note, see its dependencies, and clear the routine queue in seconds, and nothing important lives only in the browser.

## Positioning
Not a notes app and not a dashboard: a window onto a plain folder that Claude Code agents and the owner both edit. The graph, routines and queue are all reconstructible from the files.

## Operating Context
- Workspace folder with `CLAUDE.md` (hub), `MAP.md`, `routines.yaml`, `pulse/` (runs log, needs-human-check queue), and six domain folders.
- Agents (Claude Code) run routines and propose changes into the queue; only the owner marks items complete.
- Used on a desktop browser at a desk, often at night *(inferred)*.

## Capabilities and Constraints
- Domains: knowledge, physics-math, engineering, systems, training, creative.
- Node types: map-root, note, skill, routine, project, log.
- Views: RINGS, CIRCLE, AREAS, LINKS, TIMELINE, 3D ORBIT.
- Sources: server disk folder (`WORKSPACE_DIR`), browser folder via File System Access API, bundled sample snapshot.
- Keyboard-first command bar.

## Brand Commitments
- Name: SHADOW // AI OS.
- Owner-pinned look: dark tactical HUD, obsidian/charcoal ground, hex-grid/scanline texture, 1px borders, cyan/amber/emerald telemetry accents, rotating arc rings, JetBrains Mono readouts with a sharp geometric UI sans. No SaaS cards, pastel badges, bouncy shadows, or purple/indigo gradients.

## Evidence on Hand
Sample workspace content is authored from the owner's stated subjects (courses, ESP32 projects, training, reading list). All dates, logs and run records in it are synthetic starter data.

## Product Principles
1. Files are the truth; the UI is a window.
2. Agents propose, the human disposes.
3. Every view answers "what is connected to this?"
4. Keyboard before mouse.

## Accessibility & Inclusion
Honor `prefers-reduced-motion`; motion toggle defaults off when it is set. Text contrast ≥ 4.5:1 on the dark ground *(inferred standard)*.
