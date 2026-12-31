# PRD Slice 1 — Pondasi Desktop Pet Lokal (0 Token)

## Tujuan
Menghadirkan aplikasi desktop Tauri v2 yang menampilkan 1 maskot SVG kucing mungil transparan di atas layar, bergerak acak dalam batas aman area kerja layar (`work_area`), merespons sentuhan mouse (klik, elus, drag & drop dengan gravitasi), serta dikendalikan melalui System Tray dan menu klik kanan.

## Non-Goals Slice 1
- Belum ada upload gambar karakter atau import/export `.zip`.
- Belum ada jendela Settings lengkap maupun penyimpanan API key.
- Belum ada chat AI, panggilan API Gemini, suara/TTS, alarm, atau snapshot kamera/layar.

## Keputusan Desain Hasil `/grill-me`
- **Target OS:** Cross-platform (Windows, macOS, Linux sejak v1).
- **Maskot Bawaan:** Kucing mungil SVG transparan (~120px karakter di dalam jendela `156×156` logical px agar efek hati/bintang/`Zzz` dan lompatan kecil tidak terpotong sekaligus tidak memblokir area kerja).
- **Aturan Mendarat Drag & Drop:** Saat karakter diseret ke udara lalu dilepas, karakter jatuh dengan animasi gravitasi ringan dan mendarat tepat di lantai area kerja aman (tepat di atas taskbar/dock).

## Requirement (Format EARS)
- **R1 (Jendela Pet):** Saat aplikasi dijalankan, sistem harus menampilkan satu jendela `pet` frameless, transparan, always-on-top, skip-taskbar, dan tidak bisa di-resize manual.
- **R2 (Preset Bawaan):** Sistem harus menampilkan 1 maskot SVG kucing mungil bawaan dengan variasi visual/CSS untuk status `idle`, `walk`, `happy`, `dragged`, `sit`, dan `sleep`.
- **R3 (System Tray):** Saat aplikasi aktif, sistem harus menampilkan ikon System Tray berisi menu berbahasa Indonesia: `Tampilkan/Sembunyikan Pet`, `Kunci Posisi (Diam Dulu)`, `Reset Posisi`, dan `Keluar`.
- **R4 (Gerak Otomatis):** Saat `Kunci Posisi` nonaktif dan pet tidak sedang diseret, sistem harus menjalankan state machine lokal (`idle`, `walk_left`, `walk_right`, `sit`, lompat kecil sesekali, dan `sleep` setelah durasi tanpa interaksi tertentu) dengan menggerakkan posisi jendela di area aman layar serta membalik arah horizontal (`scaleX(-1)`) untuk kiri/kanan.
- **R5 (Klik & Elus):** Saat user mengklik ringan atau menggerakkan kursor bolak-balik di atas kepala karakter, sistem harus langsung beralih ke `happy` dengan animasi memantul kecil dan ikon hati/bintang sementara.
- **R6 (Drag, Drop & Gravitasi):** Saat user menahan & menyeret karakter, sistem harus beralih ke `dragged` dan mengikuti kursor; saat dilepas di udara, sistem harus menerapkan animasi jatuh/gravitasi ringan hingga menempel tepat di atas lantai area aman (taskbar/dock).
- **R7 (Menu Klik Kanan):** Saat user klik kanan pada karakter, sistem harus menampilkan menu ringkas minimal berisi `Kunci Posisi (Diam Dulu)`, `Reset Posisi`, `Sembunyikan Pet`, dan `Keluar`.

## Edge Cases Wajib
- Koordinat gerak tidak boleh keluar layar atau tenggelam di bawah taskbar/dock.
- Jika posisi berada di luar batas layar (atau user menekan `Reset Posisi`), pet harus kembali ke posisi aman yang terlihat di atas lantai area aman.
- Ukuran jendela dibuat pas seukuran karakter (+ margin efek tipis) agar tidak memblokir area layar kerja dan tidak mengganggu fokus ketikan user.
- Spam klik/elus cepat tidak boleh membuat pet macet di state `happy` atau menyebabkan error koordinat.

## Acceptance Checks (Pass/Fail)
- [x] **AC1:** Type-check TypeScript (`npx tsc --noEmit`), `cargo check`, dan build Tauri lulus tanpa error (output dilampirkan).
- [x] **AC2:** Jendela terbuka transparan tanpa border putih/hitam dan tetap always-on-top.
- [x] **AC3:** Pet berpindah state dan berjalan kiri/kanan dalam batas aman layar tanpa tertutup taskbar.
- [x] **AC4:** Klik/elus memicu `happy`, drag memicu `dragged`, dan melepas di udara menurunkannya dengan gravitasi hingga menempel tepat di atas taskbar.
- [x] **AC5:** `Kunci Posisi` menghentikan gerak; `Reset Posisi` mengembalikan ke area aman; `Sembunyikan/Tampilkan` bekerja; `Keluar` menutup proses sepenuhnya tanpa proses tersisa.
- [x] **AC6:** Tidak ada dev server/watcher dijalankan sebagai background task; perintah terminal manual diberikan di akhir.
