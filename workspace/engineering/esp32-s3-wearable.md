---
id: esp32-s3-wearable
title: ESP32-S3 wearable assistant
type: project
domain: engineering
updated: 2026-12-16
summary: "Wrist-worn assistant: I2S mic, haptic motor, BLE to phone. v0.3 = wake word + vibration timer."
links: [engineering, c-hardware-notes, cp2102-usb-c-devkit, boxing-reflex-drills]
status: active
---
# ESP32-S3 wearable assistant

**Status:** v0.3 in progress

## Hardware
- ESP32-S3-WROOM-1 (8MB PSRAM), INMP441 I2S mic, coin vibration motor via 2N7002, 400 mAh LiPo.

## Milestones
- [x] v0.1 blink + BLE advertise
- [x] v0.2 I2S capture at 16 kHz, RMS meter over BLE
- [ ] v0.3 wake word (ESP-SR) + vibration interval timer
- [ ] v0.4 round timer for [[boxing-reflex-drills]]

Firmware notes: [[c-hardware-notes]]. Flashing over [[cp2102-usb-c-devkit]].
