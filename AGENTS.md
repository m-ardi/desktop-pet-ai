# AGENTS.md — Pedoman Kerja DesktopPet AI

Dokumen ini menjadi aturan kerja wajib untuk seluruh sesi pengembangan **DesktopPet AI**.

## 1. Stack & Bahasa Target
- **Stack wajib:** Tauri v2 + Vite + TypeScript + HTML/CSS minimal.
- **Tanpa framework UI berat** (seperti React/Vue/Angular/Svelte) kecuali disetujui eksplisit oleh user pada `/plan`.
- **Target OS:** Cross-platform (Windows, macOS, Linux sejak v1).
- **Bahasa UI & konten default:** Seluruh label UI, item menu, pesan error singkat, dan default system prompt pet wajib menggunakan **Bahasa Indonesia yang natural dan santai**.

## 2. Aturan Anti-Halusinasi & Verifikasi
- **DILARANG menebak** API Tauri, nama plugin, konfigurasi permissions/capabilities, endpoint API, nama model Gemini, atau daftar suara/model ElevenLabs dari ingatan.
- Selalu periksa manifest lokal (`package.json`, `Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/gen/schemas/desktop-schema.json`) dan dokumentasi resmi terbaru sebelum menulis kode. Jika akses dokumentasi tidak tersedia, berhenti dan minta konfirmasi user.
- Jika ditemukan kebutuhan yang ambigu, bertentangan, atau blocker environment, tandai **`NEEDS CLARIFICATION`** dan tanyakan kepada user—jangan berasumsi sendiri.

## 3. Alur Pengembangan & Kualitas
- Kerjakan **HANYA 1 vertical slice per sesi**. Jangan melompat ke fitur slice berikutnya di luar ruang lingkup sesi aktif.
- Jangan mengklaim pekerjaan selesai tanpa bukti: selalu lampirkan ringkasan output perintah cek (`npx tsc --noEmit`, `cargo check`, dan build) setelah edit terakhir.
- **JANGAN menjalankan dev server atau watcher berjangka panjang** (`npm run dev`, `npm run tauri dev`, `vite`, dll.) sebagai background task. Berikan perintah terminal manual agar user menjalankannya sendiri.

## 4. Keamanan & Privasi Wajib
- **DILARANG hardcode** API key, model ID mati, atau `voice_id` default lama di dalam kode sumber.
- Semua API key BYOK wajib disimpan di OS secure storage/keychain (bukan plaintext JSON atau `localStorage`).
- AI hanya boleh memanggil fungsi lokal yang sudah di-whitelist secara eksplisit. **DILARANG** menambahkan eksekusi terminal/shell/CMD bebas atau akses/hapus file sistem sembarangan.
- Izin lihat layar dan kamera wajib **OFF secara default** dan snapshot JPEG terkompresi tidak pernah disimpan ke disk (hapus dari memori setelah request selesai).
