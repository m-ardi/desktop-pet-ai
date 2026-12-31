# PRD Slice 5 — Scheduler Alarm Bicara & Persepsi Layar/Kamera Proaktif

## Tujuan
Menghadirkan kemampuan pendamping proaktif yang aman dan hemat kuota pada **DesktopPet AI**:
1. **Scheduler / Alarm Lokal Bicara (Tanpa Kamera):** timer fokus/istirahat berulang dan alarm jam tertentu (`HH:MM`) dengan tombol **`Snooze 5m`** dan **`Selesai`** pada bubble pet.
2. **Persepsi Layar & Kamera Proaktif:** dua toggle izin terpisah (**OFF secara default**), mengambil **single snapshot JPEG terkompresi kecil** (tidak pernah disimpan ke disk, dihapus dari memori setelah request), indikator visual kecil saat pengambilan, interval default aman **30–60 menit** (default 45 menit) dengan peringatan bila terlalu cepat, cooldown, penghormatan terhadap Snooze/Mute, dan logika **`[DIAM]`**.

## Non-Goals Slice 5
- Tidak ada video streaming webcam atau perekaman layar terus-menerus.
- Tidak ada penyimpanan foto layar atau webcam ke disk lokal maupun cloud.
- Tidak ada akses shell/CMD bebas atau manipulasi file sistem bebas.

## Requirement (Format EARS)
- **R1 (Alarm Fokus/Istirahat Berulang & Jam Tertentu):** Pengguna dapat mengaktifkan pengingat fokus/istirahat berulang (interval menit) dan menambahkan alarm jam tertentu (`HH:MM`) di Settings tanpa memerlukan izin kamera atau layar.
- **R2 (Tombol Snooze 5m & Selesai):** Saat alarm/pengingat berbunyi, bubble pet harus menampilkan tombol **`Snooze 5m`** (menunda 5 menit dan menghormati jeda proaktif) dan **`Selesai`**, mengubah ekspresi pet ke `reminder`, serta berbicara lewat TTS kecuali saat di-Mute.
- **R3 (2 Toggle Persepsi OFF Default):** Izin **Lihat Layar** (`screenSnapshotEnabled`) dan **Lihat Kamera** (`cameraSnapshotEnabled`) wajib terpisah dan bernilai **OFF (`false`) secara default**.
- **R4 (Single Snapshot JPEG di Memori + Indikator Visual):** Saat pemicu proaktif berjalan, sistem menampilkan indikator visual kecil di jendela `pet`, mengambil maksimal 1 gambar JPEG kecil terkompresi (lebar maks 640px), segera mematikan track kamera bila aktif, tidak pernah menyimpannya ke disk, dan menghapusnya dari memori setelah request Gemini selesai.
- **R5 (Interval Aman, Peringatan & Cooldown):** Interval proaktif default adalah **45 menit** (rentang aman 30–60 menit). Jika pengguna menyetel interval `< 30` menit, Settings harus menampilkan peringatan pemakaian kuota/kredit. Sistem juga menerapkan cooldown antar komentar proaktif serta menunda pengecekan saat Snooze atau Mute aktif.
- **R6 (Logika `[DIAM]`):** Jika Gemini menilai tidak ada hal penting untuk dikomentari dan membalas `[DIAM]`, sistem tidak menampilkan bubble chat dan tidak memanggil TTS.
- **R7 (Ketahanan Error & Privasi Global):** Saat offline, API error, kredit habis, atau izin kamera/layar ditolak OS, fitur snapshot nonaktif/skip secara aman tanpa crash dan gerak lokal pet tetap berjalan normal.

## Acceptance Checks (Pass/Fail)
- [x] **AC1:** `npx tsc --noEmit`, `npm run build`, `cargo check`, `cargo test`, dan build Tauri lulus tanpa error.
- [x] **AC2:** Toggle `Lihat Layar` dan `Lihat Kamera` default OFF (`false`), interval default 45 menit, dan peringatan muncul bila interval disetel terlalu cepat (`< 30` menit).
- [x] **AC3:** Logika `[DIAM]` terverifikasi menahan bubble & TTS saat tidak ada yang perlu dikomentari (unit test lulus).
- [ ] **AC4:** Alarm fokus/istirahat berulang & jam tertentu memunculkan bubble dengan tombol `Snooze 5m` dan `Selesai` tanpa memerlukan kamera. *(Siap uji manual di aplikasi)*
- [ ] **AC5:** Snapshot layar/kamera memakai single JPEG di memori (tanpa file disimpan ke disk), menampilkan indikator visual kecil saat pengambilan, dan tidak crash jika izin ditolak OS atau sedang offline. *(Siap uji manual di aplikasi)*
- [x] **AC6:** Tidak ada dev server/watcher dijalankan sebagai background task; perintah terminal manual diberikan di akhir.
