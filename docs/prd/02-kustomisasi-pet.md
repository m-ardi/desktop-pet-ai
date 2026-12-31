# PRD Slice 2 — Kustomisasi Karakter PNGTuber & Paket `.zip`

## Tujuan
Memungkinkan pengguna mengganti maskot bawaan dengan desain karakter transparan **PNG/GIF/WebP** bergaya PNGTuber (hanya slot `idle` wajib; 8 slot ekspresi/aksi lain opsional dengan fallback animasi CSS + badge ikon), melakukan **import/export paket `.zip` + `pet.json`** yang aman, serta memilih dan mengelola karakter melalui **Galeri Pet** di jendela **Settings**.

## Non-Goals Slice 2
- Belum ada konfigurasi API key Gemini / ElevenLabs, keychain OS, chat AI, TTS suara, alarm bicara, atau snapshot kamera/layar.
- Tidak mendukung format Live2D (`.moc3`), VRM (`.vrm`), atau Rive (`.riv`).

## Requirement (Format EARS)
- **R1 (Akses Galeri Pet di Settings):** Saat user memilih `Galeri Pet & Pengaturan` dari System Tray atau menu klik kanan pada pet, sistem harus membuka (atau memfokuskan) jendela `settings` yang menampilkan Galeri Pet dan Editor Karakter dalam Bahasa Indonesia yang natural.
- **R2 (Preset Bawaan + Custom Pet):** Galeri Pet harus selalu menyertakan preset `Kucing Mungil (Bawaan)` dari Slice 1 bersama seluruh karakter custom yang tersimpan di direktori data aplikasi (`app_data_dir/pets`), dan memungkinkan user mengganti pet aktif secara langsung tanpa restart.
- **R3 (Slot Upload PNG/GIF/WebP):** Saat membuat atau mengedit karakter custom, sistem harus menyediakan 9 slot gambar:
  - Wajib: `idle`
  - Opsional: `walking`, `talking`, `thinking`, `happy`, `surprised`, `dragged`, `sleep`, `reminder`
  Sistem harus memvalidasi ukuran file (maksimal 5 MB/file) serta format berdasarkan ekstensi dan *magic bytes* asli (`PNG`, `GIF`, `WebP`).
- **R4 (Fallback Animasi CSS + Badge Ikon):** Saat pet custom aktif berada pada status selain `idle` dan slot gambar status tersebut kosong, jendela `pet` (dan pratinjau di Settings) harus menampilkan gambar slot `idle` dengan animasi CSS khusus status tersebut serta badge ikon kecil yang menandakan status aktifnya.
- **R5 (Import Paket `.zip` + `pet.json`):** Saat user mengimpor file `.zip`, sistem harus memvalidasi ukuran arsip (maksimal 25 MB, batas entri & batas ukuran ekstrak), menolak path traversal (Zip Slip melalui `enclosed_name`), memvalidasi skema `pet.json`, memastikan slot `idle` tersedia, dan memvalidasi magic bytes setiap gambar sebelum menyimpannya ke koleksi pet.
- **R6 (Export Paket `.zip`):** Saat user mengekspor karakter custom, sistem harus mengemas `pet.json` beserta seluruh aset slot aktifnya ke dalam file `.zip` standar melalui dialog simpan OS.
- **R7 (Pratinjau Status & Hapus Pet):** Di jendela Settings, user dapat menguji pratinjau 9 status karakter beserta fallback-nya, serta menghapus karakter custom (jika pet yang dihapus sedang aktif, sistem otomatis kembali ke `Kucing Mungil (Bawaan)`).

## Edge Cases & Keamanan Wajib
- File non-gambar (atau file HTML/EXE/SVG yang diganti ekstensi menjadi `.png`) wajib ditolak oleh pemeriksa *magic bytes*.
- Arsip `.zip` berisi path `../`, path absolut, entri berlebih, atau *zip bomb* (ukuran ekstrak melampaui batas) wajib ditolak bersih tanpa menyentuh file di luar folder staging/pet.
- Jika file aset pet aktif di disk tiba-tiba hilang/korup, jendela `pet` harus jatuh kembali dengan aman ke `Kucing Mungil (Bawaan)` tanpa crash.
- Arah hadap kiri/kanan (`scaleX(-1)`) hanya membalik visual karakter, tidak membalik teks `Zzz` atau badge ikon status.

## Acceptance Checks (Pass/Fail)
- [x] **AC1:** Type-check TypeScript (`npx tsc --noEmit`), `cargo check`, dan build Tauri lulus tanpa error (output dilampirkan).
- [x] **AC2:** Menu System Tray & klik kanan membuka jendela Settings yang menampilkan Galeri Pet + preset `Kucing Mungil (Bawaan)`.
- [x] **AC3:** Upload karakter custom dengan hanya slot `idle` (PNG/GIF/WebP) berhasil disimpan, diaktifkan ke jendela `pet`, dan saat `walk`/`happy`/`dragged`/`sleep` menampilkan fallback `idle` + animasi CSS + badge ikon.
- [x] **AC4:** Mengisi slot opsional (mis. `walking` atau `happy`) menggantikan fallback dengan aset slot tersebut secara langsung di pratinjau & jendela `pet`.
- [x] **AC5:** Export `.zip` menghasilkan paket valid berisi `pet.json` + aset, dan import `.zip` tersebut kembali (serta penolakan `.zip` korup/path traversal) bekerja dengan pesan Bahasa Indonesia yang jelas.
- [x] **AC6:** Tidak ada dev server/watcher dijalankan sebagai background task; perintah terminal manual diberikan di akhir.
