# Ringkasan Produk — DesktopPet AI (v1)

## Visi Singkat
**DesktopPet AI** adalah aplikasi desktop native ringan berbasis Tauri v2 yang menghadirkan karakter pendamping interaktif di atas layar kerja pengguna, dengan arsitektur BYOK (*Bring Your Own Key*) untuk kecerdasan proaktif dan suara opsional.

## Keputusan Produk Final (Terkunci)
- **Framework Desktop:** Tauri v2 (ringan & hemat RAM; Electron/PySide6 ditolak untuk v1).
- **Target OS:** Cross-platform (Windows, macOS, Linux sejak v1).
- **Otak AI (Slice 3+):** Google AI Studio / Gemini API (BYOK) untuk chat, analisis snapshot layar/kamera, dan function calling lokal ter-whitelist.
- **Suara TTS (Slice 4+):** ElevenLabs (BYOK, opsional) dengan fallback otomatis ke TTS bawaan browser/OS (Web Speech API) jika key kosong, offline, error, atau kredit habis. Gemini audio tidak dijadikan TTS utama.
- **Desain Karakter v1:**
  - Slice 1: 1 maskot SVG bawaan (kucing mungil transparan).
  - Slice 2: Slot gambar transparan PNG/GIF/WebP gaya PNGTuber (hanya slot `idle` yang wajib).
- **Persepsi Layar & Kamera (Slice 5):** Single snapshot JPEG terkompresi berdasarkan pemicu/interval (bukan video streaming), OFF secara default, dan tidak pernah disimpan ke disk.
- **Gerak & Sentuhan:** 100% lokal (`0 token API`). Panggilan AI hanya dilakukan saat chat, alarm bicara, atau interval proaktif.

## Non-Goals v1 (Dilarang Dibuat)
- Tidak ada server backend, sistem akun/login, database cloud, atau proxy API milik developer.
- Tidak ada dukungan Live2D (`.moc3`), 3D VRM (`.vrm`), atau Rive (`.riv`) di versi 1.
- Tidak ada bundling model LLM/STT/TTS lokal berat (seperti Ollama atau Whisper).
- Tidak ada streaming video webcam atau perekaman layar terus-menerus.
- Tidak ada akses shell/CMD bebas atau manipulasi file sistem bebas oleh AI.

## Peta 5 Vertical Slice

### Slice 1 (Sesi Aktif): Pondasi Desktop Pet Lokal (0 Token)
- Jendela pet frameless, transparan, always-on-top, skip-taskbar, tidak bisa di-resize manual.
- 1 maskot SVG bawaan (kucing mungil ~120px) dengan state `idle`, `walk`, `happy`, `dragged`, `sit`, `sleep`.
- State machine gerak otomatis lokal di dalam batas aman `work_area` layar (tidak tertutup taskbar/dock).
- Interaksi mouse: klik/elus -> `happy`, drag & drop di udara -> jatuh dengan gravitasi ringan menempel tepat di atas taskbar/lantai area aman, klik kanan -> menu ringkas.
- System Tray dengan kontrol `Tampilkan/Sembunyikan Pet`, `Kunci Posisi (Diam Dulu)`, `Reset Posisi`, dan `Keluar`.

### Slice 2: Kustomisasi Karakter & Paket Pet (`.zip`)
- Upload desain PNG/GIF/WebP (hanya `idle` wajib; slot opsional: `walking`, `talking`, `thinking`, `happy`, `surprised`, `dragged`, `sleep`, `reminder` dengan fallback animasi CSS + badge ikon bila kosong).
- Import/export paket `.zip` + `pet.json` (validasi tipe/ukuran & proteksi path traversal).
- Galeri pemilihan pet di Settings.

### Slice 3: Settings, Keychain, BYOK Gemini & Whitelisted Tool Calling
- Jendela `settings`, penyimpanan aman OS keychain untuk 2 API key.
- Integrasi BYOK Gemini API: input key Show/Hide + Test, kolom Model ID editable tanpa hardcode, system prompt pendek 1–2 kalimat tanpa markdown/emoji, sliding window riwayat, rate limit per jam, mini chat bubble.
- Parser tag emosi (`[senang]`, `[kaget]`, `[ngantuk]`, `[berpikir]`, `[pengingat]`, `[normal]`) yang dipotong dari teks/TTS.
- Whitelisted tool calling lokal: `set_timer`, `set_alarm`, `add_note`, `change_pet_state`.

### Slice 4: Integrasi BYOK ElevenLabs TTS Opsional
- Verifikasi ulang dokumentasi resmi ElevenLabs saat implementasi (model aktif, tarif kredit per karakter seperti model hemat 0,5 vs 1 kredit/karakter, penghapusan legacy default voices per 31 Desember 2026, serta batasan Voice Library pada paket Free).
- `GET /v1/voices` dinamis + input manual `Voice ID`, cek sisa kredit via `GET /v1/user/subscription`, `POST /v1/text-to-speech/{voice_id}`, opsi audio tag yang dipotong dari bubble, cache MP3 lokal untuk kalimat berulang, antrean tunggal 1 request aktif, dan fallback Web Speech API.

### Slice 5: Alarm Bicara & Persepsi Layar/Kamera Proaktif
- Scheduler/alarm lokal bicara (timer fokus/istirahat berulang & jam tertentu + tombol `Snooze 5m` / `Selesai` tanpa kamera).
- Snapshot layar & kamera proaktif: 2 toggle terpisah OFF default, JPEG kecil dihapus dari memori setelah request, indikator visual kecil saat mengambil snapshot, interval default aman 30–60 menit dengan peringatan jika terlalu cepat, cooldown, menghormati Snooze/Mute, dan logika `[DIAM]` agar tidak menampilkan bubble atau memanggil TTS bila tidak ada yang perlu dikomentari.

## Aturan Error Global (Slice 3–5)
- Saat offline, API error, atau kredit habis: gerak lokal pet tetap berjalan normal tanpa mengganggu desktop.
- Saat izin kamera/layar mati atau ditolak OS: fitur snapshot nonaktif secara aman tanpa crash.
