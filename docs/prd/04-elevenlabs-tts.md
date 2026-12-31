# PRD Slice 4 — Integrasi BYOK ElevenLabs TTS Opsional & Fallback Web Speech

## Tujuan
Memberikan suara bicara pada **DesktopPet AI** dengan **BYOK ElevenLabs TTS** (opsional) dan **fallback otomatis ke Web Speech API** (`window.speechSynthesis` bawaan browser/OS) apabila API key kosong, offline, Voice ID/Model ID belum diisi, terjadi error API, atau kredit karakter habis.

## Verifikasi Dokumentasi Resmi ElevenLabs (30 Desember 2026)
- **Autentikasi:** Header `xi-api-key` pada base URL `https://api.elevenlabs.io`.
- **Endpoint Dinamis yang Digunakan:**
  - `GET /v1/voices` — mengambil daftar suara yang tersedia di akun user + dukungan input manual `Voice ID` (tanpa hardcode legacy `voice_id` default).
  - `GET /v1/models` — mengambil daftar model TTS aktif secara dinamis (`eleven_flash_v2_5`, `eleven_multilingual_v2`, `eleven_v3`, dll.).
  - `GET /v1/user/subscription` — membaca `character_count`, `character_limit`, dan `tier` untuk menampilkan sisa kredit.
  - `POST /v1/text-to-speech/{voice_id}?output_format=mp3_44100_128` — menghasilkan audio MP3.
- **Catatan Tarif & Batasan Resmi:**
  - Model cepat seperti **Eleven Flash v2.5** / **Turbo v2.5** memiliki tarif hemat (~0,5 kredit/karakter), sedangkan model standar/ekspresif seperti **Eleven Multilingual v2** dan **Eleven v3** bertarif 1 kredit/karakter (`eleven_v3` mendukung *audio tags*).
  - **Legacy Default Voices** (Rachel, Adam, Antoni, dll.) dihentikan per **31 Desember 2026** dan digantikan **Infinity voices**; selain itu **Voice Library** memiliki pembatasan akses API pada paket **Free** (pengguna Free perlu memakai suara dari *Voice Design / My Voices* atau akan otomatis memakai Web Speech API).

## Non-Goals Slice 4
- Belum ada scheduler/alarm berulang dengan tombol `Snooze 5m` / `Selesai` maupun snapshot layar/kamera proaktif (masuk Slice 5).
- Tidak menjadikan audio Gemini sebagai TTS utama.
- Tidak membundel engine TTS lokal berat (seperti Coqui/Piper/Whisper).

## Requirement (Format EARS)
- **R1 (Konfigurasi Suara & Mute):** Sistem harus menyediakan pengaturan TTS opsional (aktif/nonaktif, tombol cepat **Bisukan Suara (Mute)** di System Tray & menu klik kanan, `voice_id` manual + pilihan dinamis, `model_id` editable + pilihan dinamis, dan opsi *audio tags*).
- **R2 (Tanpa Hardcode Legacy):** Kode sumber tidak boleh menanam `voice_id` default lama atau model ID mati. Key ElevenLabs dibaca dari OS keychain (`keyring`).
- **R3 (Test Koneksi, Kuota & Daftar Suara/Model):** Saat user menekan **Test & Muat Suara** di Settings, sistem memanggil `GET /v1/user/subscription`, `GET /v1/voices`, dan `GET /v1/models` untuk menampilkan sisa karakter serta opsi suara dan model aktif.
- **R4 (Audio Tags & Bubble Bersih):** Semua tag kurung siku (tag emosi seperti `[senang]` maupun *audio tags* seperti `[cheerfully]`/`[laughs]`) harus dipotong bersih dari teks yang ditampilkan di bubble chat dan teks untuk Web Speech API. Jika opsi *audio tags* aktif untuk ElevenLabs, tag ekspresif hanya dikirim ke request ElevenLabs.
- **R5 (Cache MP3 Lokal):** Sistem harus menyimpan hasil MP3 ElevenLabs di folder cache lokal (`app_data_dir/tts_cache`) berdasarkan hash `(voice_id, model_id, text)` agar kalimat yang sama tidak memakan kredit ulang, dengan batas jumlah/ukuran cache yang aman dan tombol hapus cache.
- **R6 (Antrean Tunggal 1 Request Aktif):** Sistem hanya boleh menjalankan maksimal 1 proses sintesis/pemutaran TTS dalam satu waktu; permintaan ucapan baru menggantikan ucapan lama secara bersih tanpa tumpang tindih suara.
- **R7 (Fallback Otomatis Web Speech API):** Jika suara aktif dan tidak di-mute, tetapi key kosong, Voice ID/Model ID kosong, offline, error HTTP (401/402/403/429/5xx), atau kredit habis, sistem otomatis berbicara via Web Speech API lokal tanpa error fatal.

## Acceptance Checks (Pass/Fail)
- [x] **AC1:** `npx tsc --noEmit`, `npm run build`, `cargo check`, `cargo test`, dan build Tauri lulus tanpa error.
- [x] **AC2:** Tidak ada hardcode `voice_id` default lama atau API key di kode sumber; key ElevenLabs diambil dari OS keychain.
- [ ] **AC3:** Settings tab **Suara (TTS)** mampu memuat suara (`GET /v1/voices`), model (`GET /v1/models`), dan sisa kredit (`GET /v1/user/subscription`), serta menerima input manual `Voice ID` & `Model ID`. *(Siap uji manual dengan key ElevenLabs Anda)*
- [x] **AC4:** Parser memotong tag emosi & *audio tags* dari teks bubble/Web Speech, serta cache MP3 menyimpan & memakai ulang audio kalimat berulang (terverifikasi unit test).
- [ ] **AC5:** Antrean tunggal TTS dan fallback otomatis ke Web Speech API bekerja saat ElevenLabs key kosong / error / offline, serta kontrol `Bisukan Suara` bekerja di System Tray & klik kanan. *(Siap uji manual di aplikasi)*
- [x] **AC6:** Tidak ada dev server/watcher dijalankan sebagai background task; perintah terminal manual diberikan di akhir.
