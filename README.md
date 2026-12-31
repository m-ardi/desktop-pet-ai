# DesktopPet AI

Lightweight cross-platform native desktop pet built with **Tauri v2**, **TypeScript**, and **Vite**, powered by **BYOK (Bring Your Own Key)** Google Gemini & optional ElevenLabs TTS.

![DesktopPet AI Preview](docs/assets/preview.png)

## Features
- **Local Desktop Pet (`0` API tokens for movement):** Transparent, frameless, always-on-top chibi cat SVG mascot with local state machine (`idle`, `walk`, `sit`, `sleep`, `happy`, `dragged`, `talking`, `surprised`, `reminder`), petting/click response, drag-and-drop gravity, and System Tray + right-click controls.
- **Custom PNGTuber Characters & `.zip` Packs:** Upload transparent `PNG`/`GIF`/`WebP` sprites (only `idle` required; optional slots fall back to CSS animations + status badges), plus secure `.zip` import/export with magic-byte validation and path-traversal protection.
- **BYOK Gemini Chat, Voice Input & Whitelisted Tools:** Talk directly via microphone or mini chat bubble, dynamic model loading (`GET /v1beta/models`), emotion-tag parsing, sliding history window, hourly rate limit, and 4 whitelisted local tools (`set_timer`, `set_alarm`, `add_note`, `change_pet_state`).
- **Optional BYOK ElevenLabs TTS + Web Speech Fallback:** Dynamic voices/models/subscription lookup, local MP3 phrase cache, single-flight audio queue, and automatic fallback to OS/browser Web Speech API.
- **Proactive Alarms & Privacy-First Snapshots:** Focus/break interval reminders and daily `HH:MM` alarms with `Snooze 5m` / `Done`, plus opt-in (OFF by default) single in-memory JPEG screen/camera snapshots with `[DIAM]` silence logic.

## Security & Privacy
- API keys are stored in your **OS Keychain / Credential Manager** (never in source code, `.env`, plaintext JSON, or `localStorage`).
- Screen and camera snapshot permissions are **OFF by default**, never stream video, and are never written to disk.
- No arbitrary shell/filesystem execution is exposed to the AI.

## Development

### Prerequisites
- Node.js 20+
- Rust (`rustup`) + platform Tauri v2 build prerequisites (MSVC C++ Build Tools + WebView2 on Windows)

### Run Locally
```bash
npm install
npm run tauri dev
```

### Type-Check, Test & Build
```bash
npm run build
cd src-tauri && cargo check && cargo test --lib
cd .. && npx tauri build
```
