# DesktopPet AI

Lightweight cross-platform native desktop pet built with **Tauri v2**, **TypeScript**, and **Vite**, powered by **BYOK (Bring Your Own Key)** Google Gemini & optional ElevenLabs TTS.

![DesktopPet AI Preview](docs/assets/preview.png)

## Features
- **Local Desktop Pet (`0` API tokens for movement):** Transparent, frameless, always-on-top chibi cat SVG mascot with local state machine (`idle`, `walk`, `sit`, `sleep`, `happy`, `dragged`, `talking`, `surprised`, `reminder`), petting/click response, drag-and-drop gravity, and System Tray + right-click controls.
- **Custom PNGTuber Characters & `.zip` Packs:** Upload transparent `PNG`/`GIF`/`WebP` sprites (only `idle` required; optional slots fall back to CSS animations + status badges), plus secure `.zip` import/export with magic-byte validation and path-traversal protection.
- **BYOK Gemini Chat, Direct Voice Input & Whitelisted Tools:** Talk directly via microphone or mini chat bubble, dynamic model loading (`GET /v1beta/models`), emotion-tag parsing, sliding history window, hourly rate limit, and 4 whitelisted local tools (`set_timer`, `set_alarm`, `add_note`, `change_pet_state`).
- **Optional BYOK ElevenLabs TTS + Web Speech Fallback:** Dynamic voices/models/subscription lookup, local MP3 phrase cache, single-flight audio queue, and automatic fallback to OS/browser Web Speech API.
- **Proactive Alarms & Privacy-First Snapshots:** Focus/break interval reminders and daily `HH:MM` alarms with `Snooze 5m` / `Done`, plus opt-in (OFF by default) single in-memory JPEG screen/camera snapshots with `[DIAM]` silence logic.
- **Bilingual UI (`ID | EN`):** Switch seamlessly between Bahasa Indonesia and English from the Settings sidebar (synced live to the Pet window).

## Security & Privacy
- API keys are stored in your **OS Keychain / Credential Manager** (never in source code, `.env`, plaintext JSON, or `localStorage`).
- Screen and camera snapshot permissions are **OFF by default**, never stream video, and are never written to disk.
- No arbitrary shell/filesystem execution is exposed to the AI.

---

## How to Install & Run

### Option 1: Prebuilt Installer (Recommended when available on Releases)
Check the [**Releases**](https://github.com/m-ardi/desktop-pet-ai/releases) page for prebuilt installers:

- **Windows (10/11 — 64-bit):**
  1. Download the `*-setup.exe` (NSIS) or `.msi` installer.
  2. Double-click to install, then launch **DesktopPet AI** from the Start Menu.
  3. *Note:* If Windows SmartScreen warns *"Windows protected your PC"* (because the app is unsigned), click **More info → Run anyway**.
- **macOS / MacBook (Apple Silicon M1–M4 & Intel):**
  1. Download the `.dmg` matching your chip (`aarch64` for Apple Silicon M1/M2/M3/M4, or `x64` for Intel).
  2. Open the `.dmg` and drag **DesktopPet AI** into your **Applications** folder.
  3. *Note:* On first launch, if macOS Gatekeeper warns *"unidentified developer"* or *"app is damaged"*, right-click the app → **Open**, or run once in Terminal:
     ```bash
     xattr -cr "/Applications/DesktopPet AI.app"
     ```
- **Linux:**
  1. Download the `.AppImage` or `.deb` package.
  2. For `.AppImage`, make it executable (`chmod +x DesktopPet*.AppImage`) and run it.

---

### Option 2: Run or Build from Source (All Platforms)

#### 1. Clone the repository
```bash
git clone https://github.com/m-ardi/desktop-pet-ai.git
cd desktop-pet-ai
```

#### 2. Install platform prerequisites

<details>
<summary><strong>Windows (10 / 11)</strong></summary>

1. Install **Node.js 20+** ([nodejs.org](https://nodejs.org/)).
2. Install **Rust** via `rustup` ([rustup.rs](https://rustup.rs/)).
3. Install **Visual Studio Build Tools 2022** with the **Desktop development with C++** workload (includes MSVC & Windows SDK).
4. Ensure **Microsoft Edge WebView2** is installed (pre-installed on Windows 11).

</details>

<details>
<summary><strong>macOS / MacBook (Apple Silicon & Intel)</strong></summary>

1. Install **Xcode Command Line Tools**:
   ```bash
   xcode-select --install
   ```
2. Install **Node.js 20+** (via [nodejs.org](https://nodejs.org/) or `brew install node`).
3. Install **Rust** via `rustup`:
   ```bash
   curl --proto '=https' --tlsv1.2 https://sh.rustup.rs -sSf | sh
   ```

</details>

<details>
<summary><strong>Linux (Ubuntu / Debian)</strong></summary>

1. Install **Node.js 20+** and **Rust** (`rustup`).
2. Install Tauri v2 WebKitGTK & system tray dependencies:
   ```bash
   sudo apt update
   sudo apt install -y libwebkit2gtk-4.1-dev build-essential curl wget file \
     libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libsecret-1-dev
   ```

</details>

#### 3. Run in development mode
```bash
npm install
npm run tauri dev
```

#### 4. Build a native app / installer for your OS
```bash
npm run build
npx tauri build
```
- **Windows:** Installer is generated in `src-tauri/target/release/bundle/nsis/` (`*-setup.exe`) and `msi/`, plus standalone binary at `src-tauri/target/release/desktop-pet-ai.exe`.
- **macOS:** `.dmg` and `.app` bundle are generated in `src-tauri/target/release/bundle/dmg/` and `macos/`.
- **Linux:** `.AppImage` and `.deb` are generated in `src-tauri/target/release/bundle/`.

---

## First-Time Setup Inside the App
1. Right-click the pet (or click the System Tray icon) and open **Galeri Pet & Pengaturan** (*Pet Gallery & Settings*).
2. Switch UI language anytime using the **ID | EN** toggle in the left sidebar.
3. Open **API Keys & AI** to save your **Google Gemini API Key** (stored in OS Keychain), click **Test & Load Models**, and pick an active model.
4. *(Optional)* Open **Voice (TTS)** to add an **ElevenLabs API Key** & `Voice ID`, or leave it empty to use free built-in **Web Speech API**.
5. Double-click the pet to open chat, or click the **Mic** icon (or right-click → **Bicara Langsung (Mic)**) to talk directly.

## Verification Commands
```bash
npm run build
cd src-tauri && cargo check && cargo test --lib
```
