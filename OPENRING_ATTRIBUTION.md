# OpenRing Architecture Attribution

This project adapts architectural concepts from **OpenRing** (`https://github.com/SunZhi-Will/OpenRing`), an open-source, on-device Android RPA workflow and AI agent engine built on Android's `AccessibilityService`.

## Original License

OpenRing is distributed under the **MIT License**:

> MIT License
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.

## What Was Adapted (Architecture Only — Not UI)

- **Compact semantic UI tree extraction** via Android `AccessibilityService` (`XenoshAccessibilityService.kt`), pruning invisible/empty nodes and redacting password fields before model submission.
- **On-device permitted interaction primitives** (tap by node/coordinates, long-press, scroll, text entry, app launch, global navigation).
- **Observe → Plan → Act → Verify** ReAct loop (`DeviceAgentController.kt`) paired with server-side Gemini native Function Calling & SSE streaming (`/api/agent/step`).
- **Deterministic fast-path routing** for simple commands to reduce latency and unnecessary model calls.
- **Hardware-backed key encryption** (`SecureKeyStore.kt` using `AndroidKeyStore` AES-256-GCM).
- **Safety extensions added for Xenosh/Jarvis**: mandatory user confirmation gate for externally visible actions (posts, comments, messages, sharing, purchases, deletes), live Pause/Resume/Emergency Stop controls, and prompt-injection boundaries around screen text.

The original OpenRing Jetpack Compose UI was **not** copied; Xenosh/Jarvis keeps its own existing UI and floating bottom capsule overlay.
