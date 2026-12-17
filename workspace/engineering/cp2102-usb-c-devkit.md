---
id: cp2102-usb-c-devkit
title: CP2102 / USB-C dev kits
type: note
domain: engineering
updated: 2026-12-03
summary: Driver quirks, auto-reset circuit, and which cables actually carry data.
links: [engineering]
---
# CP2102 / USB-C dev kits

- Auto-reset: DTR/RTS → two transistors → EN and IO0. If upload hangs at "Connecting…", hold BOOT.
- Cable check: two of five USB-C cables in the drawer are charge-only. Labelled with red tape.
- S3 native USB (GPIO19/20) skips the CP2102 entirely; use it for the wearable.
