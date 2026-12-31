# PRD Slice 3 — Settings Keychain, BYOK Gemini & Whitelisted Tool Calling

## Tujuan
Menghubungkan **DesktopPet AI** dengan kecerdasan percakapan **BYOK Google Gemini API**, menyimpan 2 API key (Gemini & ElevenLabs untuk Slice 4) di **OS secure storage / keychain**, menampilkan **mini chat bubble** di atas pet, memotong tag emosi untuk menggerakkan ekspresi karakter, serta menyediakan 4 fungsi lokal ter-whitelist (`set_timer`, `set_alarm`, `add_note`, `change_pet_state`).

## Non-Goals Slice 3
- Belum memanggil ElevenLabs TTS maupun Web Speech API (masuk Slice 4).
- Belum ada scheduler/alarm berulang dengan Snooze 5m/Selesai maupun snapshot kamera/layar (masuk Slice 5).
- Dilarang keras menambahkan akses shell/CMD bebas atau akses baca/hapus file sistem bebas.

## Requirement (Format EARS)
- **R1 (OS Secure Storage untuk 2 API Key):** Sistem harus menyimpan dan membaca `gemini_api_key` dan `elevenlabs_api_key` melalui OS keychain/credential store native (`keyring`), bukan plaintext JSON maupun `localStorage`.
- **R2 (Tab Pengaturan AI di Settings):** Jendela `settings` harus menyediakan tab **Kunci API & AI** berisi input API key dengan tombol **Tampilkan/Sembunyikan** (`Show/Hide`), **Simpan**, **Hapus**, tombol **Test & Muat Model**, kolom **Model ID** yang editable tanpa hardcode model mati, textarea **System Prompt** default pendek (1–2 kalimat Bahasa Indonesia santai tanpa markdown/emoji), **Sliding Window Riwayat**, dan **Rate Limit per Jam**.
- **R3 (Test Key & Daftar Model Dinamis):** Saat tombol **Test & Muat Model** ditekan, sistem harus memanggil `GET https://generativelanguage.googleapis.com/v1beta/models` menggunakan header `x-goog-api-key`, memverifikasi key, dan mengisi opsi model aktif yang mendukung `generateContent`.
- **R4 (Mini Chat Bubble & Input Cepat):** Saat user membuka mode chat (klik kanan / System Tray `Ngobrol dengan Pet` atau double-click karakter), jendela `pet` memperluas area atas secara aman dalam `work_area` untuk menampilkan mini bubble & input pesan, lalu kembali ke ukuran ringkas `156×156` saat ditutup.
- **R5 (Sliding Window & Rate Limit):** Sebelum memanggil `POST .../models/{model}:generateContent`, sistem harus membatasi riwayat percakapan sesuai `history_window` dan membatasi jumlah request per jam sesuai `rate_limit_per_hour`.
- **R6 (Parser Tag Emosi):** Sistem harus mem-parsing tag emosi (`[senang]`, `[kaget]`, `[ngantuk]`, `[berpikir]`, `[pengingat]`, `[normal]`), menerjemahkannya ke status visual pet, dan memotong tag tersebut dari teks tampil di bubble (serta teks siap TTS).
- **R7 (Whitelisted Tool Calling):** Gemini hanya diizinkan memanggil 4 fungsi lokal (`set_timer`, `set_alarm`, `add_note`, `change_pet_state`). Pemanggilan fungsi di luar whitelist wajib ditolak.
- **R8 (Ketahanan Offline/Error):** Saat offline, API key kosong, Model ID kosong, kuota/rate limit habis, atau API error, sistem menampilkan pesan singkat santai dalam Bahasa Indonesia dan gerak lokal pet tetap berjalan tanpa crash.

## Acceptance Checks (Pass/Fail)
- [x] **AC1:** `npx tsc --noEmit`, `npm run build`, `cargo check`, `cargo test`, dan build Tauri lulus tanpa error.
- [ ] **AC2:** API key Gemini & ElevenLabs tersimpan di OS keychain (`keyring`) tanpa tersimpan di file JSON atau `localStorage`, dengan tombol Show/Hide di Settings. *(Siap uji manual di Settings -> Kunci API & AI)*
- [ ] **AC3:** Kolom Model ID editable tanpa hardcode model mati, dan tombol **Test & Muat Model** memanggil endpoint `GET /v1beta/models` resmi. *(Siap uji manual dengan key Gemini Anda)*
- [x] **AC4:** Parser tag emosi memetakan `[senang]`/`[kaget]`/`[ngantuk]`/`[berpikir]`/`[pengingat]`/`[normal]` ke state pet dan memotong tag dari teks output (terverifikasi unit test).
- [x] **AC5:** Whitelisted tool calling (`set_timer`, `set_alarm`, `add_note`, `change_pet_state`) tervalidasi aman dan menolak fungsi di luar whitelist (terverifikasi unit test & tampilan UI).
- [x] **AC6:** Tidak ada dev server/watcher dijalankan sebagai background task; perintah terminal manual diberikan di akhir.
