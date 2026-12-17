---
id: c-hardware-notes
title: C hardware notes
type: skill
domain: engineering
updated: 2026-12-14
summary: "ESP-IDF patterns: FreeRTOS tasks, I2S DMA buffers, volatile and ISRs."
links: [engineering, esp32-s3-wearable]
---
# C hardware notes (ESP-IDF)

- I2S: 4 DMA buffers × 512 frames at 16 kHz ≈ 128 ms of audio in flight.
- ISR rule: set a flag or give a semaphore, nothing else. Mark shared flags `volatile`.
- `xTaskCreatePinnedToCore`: audio on core 1, BLE on core 0.
