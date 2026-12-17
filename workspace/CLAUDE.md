---
id: claude-md
title: CLAUDE.md
type: map-root
domain: core
updated: 2026-12-17
summary: Root instructions for every agent that touches this workspace. Read first, always.
---

# SHADOW // operating instructions

This folder is the source of truth. The SHADOW screen only reads and writes these files.

## Rules for agents
1. Read [[map]] before acting. Never invent a file path that MAP.md does not list.
2. Propose, don't decide: anything that changes a plan, deletes a note or edits a log goes to `pulse/needs-human-check.yaml` with `status: open`.
3. Every note keeps frontmatter: `id`, `title`, `type`, `domain`, `updated`, `summary`, `links`.
4. Dates are ISO (`2026-12-17`). Times are 24h local.
5. Link with `[[note-id]]`. A link with no target is a bug; the nightly map check reports it.

## Domains
- [[knowledge]] — courses, languages, study methods
- [[physics-math]] — calculus, vectors, quantum, problem logs
- [[engineering]] — ESP32 hardware, web builds, file-mapped workflows
- [[systems]] — schedule, resets, transit, shutdown, quests
- [[training]] — BJJ, boxing, swimming, calisthenics
- [[creative]] — characters, concepts, references, reading

## Routines
Defined in `routines.yaml`. Run log in `pulse/runs.yaml`.
