---
id: nfc-rfid-experiments
title: Passive NFC/RFID tag experiments
type: project
domain: engineering
updated: 2026-12-12
summary: "NTAG215 stickers as physical triggers: tap desk tag → start deep-work block."
links: [engineering, environment-reset-checklist, python-hardware-notes]
status: active
---
# NFC / RFID tag experiments

- Reader: PN532 over I2C. Tags: NTAG215 (504 bytes user memory).
- Idea: tag on the desk triggers [[environment-reset-checklist]] then starts a 90-minute timer.
- Result 12-12: reads at ≤ 3 cm through 2 mm of wood, fails through the metal desk leg.
