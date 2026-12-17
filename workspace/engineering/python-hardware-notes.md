---
id: python-hardware-notes
title: Python hardware notes
type: skill
domain: engineering
updated: 2026-11-25
summary: MicroPython for quick prototypes; pyserial for logging from the bench.
links: [engineering, nfc-rfid-experiments]
---
# Python hardware notes

- MicroPython prototype first, port to C when timing matters.
- Bench logger: `pyserial` reads the board at 115200 and appends CSV to the bench log.
