export type UiLang = "id" | "en";

const LANG_STORAGE_KEY = "desktop_pet_ui_lang";

export function getSavedLang(): UiLang {
  try {
    const raw = window.localStorage.getItem(LANG_STORAGE_KEY);
    return raw === "en" ? "en" : "id";
  } catch {
    return "id";
  }
}

export function setSavedLang(lang: UiLang): void {
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Abaikan jika storage tidak tersedia
  }
}

export interface UiCopy {
  brandSub: string;
  activePetLabel: string;
  languageLabel: string;
  close: string;
  cancel: string;
  save: string;
  delete: string;
  nav: {
    gallery: string;
    ai: string;
    tts: string;
    proactive: string;
    records: string;
  };
  tabs: {
    gallery: { title: string; subtitle: string };
    ai: { title: string; subtitle: string };
    tts: { title: string; subtitle: string };
    proactive: { title: string; subtitle: string };
    records: { title: string; subtitle: string };
  };
  gallery: {
    newPet: string;
    importZip: string;
    collectionTitle: string;
    createTitle: string;
    petNameReq: string;
    petNamePlaceholder: string;
    authorOpt: string;
    authorPlaceholder: string;
    idleImgLabel: string;
    pickIdle: string;
    noFilePicked: string;
    activateNow: string;
    saveCreate: string;
    usePet: string;
    activeBtn: string;
    previewBtn: string;
    editSlotBtn: string;
    exportZip: string;
    confirmDelete: string;
    activeDot: string;
    builtinDot: string;
    authorPrefix: string;
    slotsSuffix: string;
    facingRight: string;
    facingLeft: string;
    builtinSubtitle: string;
    customSubtitlePrefix: string;
    previewBuiltinNote: string;
    previewFallbackNote: string;
    previewCustomNote: string;
    builtinHelpSummary: string;
    builtinHelpBody: string;
    saveInfo: string;
    requiredDot: string;
    optionalDot: string;
    replaceImg: string;
    uploadImg: string;
    clearSlot: string;
    slotEmptyFallback: string;
  };
  ai: {
    vaultTitle: string;
    vaultNote: string;
    geminiKeyTitle: string;
    elevenKeyTitle: string;
    savedKeychain: string;
    notSet: string;
    optionalEmpty: string;
    show: string;
    hide: string;
    saveKey: string;
    testLoadModels: string;
    brainTitle: string;
    modelIdLabel: string;
    modelIdPlaceholder: string;
    pickActiveModel: string;
    promptLabel: string;
    historyWindowLabel: string;
    rateLimitLabel: string;
    saveAi: string;
    resetPrompt: string;
    clearHistory: string;
    quotaRemaining: (rem: number, max: number) => string;
  };
  tts: {
    cardTitle: string;
    statusQuotaTitle: string;
    notChecked: string;
    keySaved: string;
    fallbackBadge: string;
    shortSummary: string;
    detailsSummary: string;
    detailsBody1: string;
    detailsBody2: string;
    testLoadVoices: string;
    goKeychain: string;
    cacheTitle: string;
    cacheDesc: string;
    clearCache: string;
    settingsTitle: string;
    singleQueueNote: string;
    enableTts: string;
    muteTts: string;
    voiceIdLabel: string;
    voiceIdPlaceholder: string;
    pickVoiceLabel: string;
    modelIdLabel: string;
    modelIdPlaceholder: string;
    pickModelLabel: string;
    audioTagsLabel: string;
    saveTts: string;
    testSpeak: string;
    testSpeakPhrase: string;
  };
  proactive: {
    perceptionTitle: string;
    defaultOff: string;
    screenToggle: string;
    cameraToggle: string;
    privacySummary: string;
    privacyDetails: string;
    intervalLabel: string;
    cooldownLabel: string;
    intervalWarning: string;
    focusToggle: string;
    focusEveryLabel: string;
    focusMsgLabel: string;
    saveProactive: string;
    testNow: string;
    alarmTitle: string;
    snoozeQuickTitle: string;
    snoozeQuickDesc: string;
    snooze5m: string;
    snooze30m: string;
    snoozeClear: string;
    snoozeOff: string;
    snoozeUntil: (time: string) => string;
    addAlarmTitle: string;
    timeLabel: string;
    labelLabel: string;
    labelPlaceholder: string;
    addBtn: string;
    noAlarms: string;
    alarmActive: string;
    alarmOff: string;
    turnOff: string;
    turnOn: string;
  };
  records: {
    tasksTitle: string;
    tasksNote: string;
    noTasks: string;
    cancelTask: string;
    notesTitle: string;
    notesNote: string;
    noNotes: string;
    createdPrefix: string;
  };
  petWindow: {
    inputPlaceholder: string;
    send: string;
    micTitle: string;
    snooze5m: string;
    done: string;
    thinking: string;
    listeningAndThinking: string;
    listeningTick: (mm: string, ss: string) => string;
    snoozedMsg: string;
    voiceTooShort: string;
    localActionPrefix: string;
    proactiveLabel: string;
  };
  slotLabels: Record<string, string>;
}

const COPY: Record<UiLang, UiCopy> = {
  id: {
    brandSub: "Pengaturan Lokal",
    activePetLabel: "Pet aktif di layar",
    languageLabel: "Bahasa",
    close: "Tutup",
    cancel: "Batal",
    save: "Simpan",
    delete: "Hapus",
    nav: {
      gallery: "Galeri Pet",
      ai: "Kunci API & AI",
      tts: "Suara (TTS)",
      proactive: "Proaktif & Alarm",
      records: "Catatan & Pengingat",
    },
    tabs: {
      gallery: {
        title: "Galeri Karakter",
        subtitle: "Pilih maskot bawaan, unggah aset PNG/GIF/WebP, atau import & export paket .zip.",
      },
      ai: {
        title: "Kunci API & Otak AI",
        subtitle: "Simpan API key aman di Keychain OS dan atur model, kepribadian, serta batas pemakaian Gemini.",
      },
      tts: {
        title: "Suara & TTS",
        subtitle: "Atur suara ElevenLabs opsional, cache MP3 lokal, dan fallback otomatis ke Web Speech API.",
      },
      proactive: {
        title: "Proaktif & Alarm",
        subtitle: "Jadwalkan pengingat fokus, alarm harian, dan atur izin snapshot layar/kamera (default mati).",
      },
      records: {
        title: "Catatan & Pengingat",
        subtitle: "Lihat catatan dan timer/alarm yang dibuat lewat obrolan atau suara langsung dengan pet.",
      },
    },
    gallery: {
      newPet: "+ Buat Pet Baru",
      importZip: "Import Paket .zip",
      collectionTitle: "Koleksi Pet",
      createTitle: "Buat Karakter PNGTuber Baru",
      petNameReq: "Nama Pet (Wajib)",
      petNamePlaceholder: "Misal: Mochi Oren",
      authorOpt: "Pembuat (Opsional)",
      authorPlaceholder: "Misal: Kamu",
      idleImgLabel: "Gambar Idle Wajib (PNG/GIF/WebP, maks 5 MB)",
      pickIdle: "Pilih Gambar Idle",
      noFilePicked: "Belum ada gambar dipilih",
      activateNow: "Langsung pakai pet ini di layar",
      saveCreate: "Simpan & Buat",
      usePet: "Pakai Pet Ini",
      activeBtn: "Aktif",
      previewBtn: "Pratinjau",
      editSlotBtn: "Edit Slot",
      exportZip: "Export .zip",
      confirmDelete: "Yakin Hapus?",
      activeDot: "Sedang Dipakai",
      builtinDot: "Bawaan",
      authorPrefix: "Pembuat",
      slotsSuffix: "slot",
      facingRight: "Hadap Kanan (Balik)",
      facingLeft: "Hadap Kiri (Balik)",
      builtinSubtitle: "Preset SVG bawaan (tidak perlu upload aset).",
      customSubtitlePrefix: "Custom PNGTuber • Pembuat",
      previewBuiltinNote: "Menampilkan animasi SVG kucing bawaan.",
      previewFallbackNote: "Slot kosong — memakai gambar idle + animasi CSS + badge ikon.",
      previewCustomNote: "Menampilkan aset gambar khusus slot ini.",
      builtinHelpSummary: "Cara pakai karakter PNG/GIF/WebP sendiri",
      builtinHelpBody: "Klik + Buat Pet Baru untuk mengunggah gambar transparan (hanya slot idle yang wajib), atau klik Import Paket .zip untuk memuat paket karakter siap pakai.",
      saveInfo: "Simpan Info",
      requiredDot: "Wajib",
      optionalDot: "Opsional",
      replaceImg: "Ganti Gambar",
      uploadImg: "Upload PNG/GIF/WebP",
      clearSlot: "Kosongkan",
      slotEmptyFallback: "Kosong — fallback idle + CSS",
    },
    ai: {
      vaultTitle: "Brankas Kunci API (OS Keychain)",
      vaultNote: "Disimpan aman di sistem, bukan JSON/localStorage",
      geminiKeyTitle: "Google Gemini API Key (Google AI Studio)",
      elevenKeyTitle: "ElevenLabs API Key (Opsional — Suara)",
      savedKeychain: "Tersimpan di Keychain",
      notSet: "Belum Diisi",
      optionalEmpty: "Opsional / Kosong",
      show: "Tampilkan",
      hide: "Sembunyikan",
      saveKey: "Simpan Key",
      testLoadModels: "Test & Muat Model",
      brainTitle: "Pengaturan Otak AI Gemini",
      modelIdLabel: "Model ID Gemini (Editable, tanpa hardcode)",
      modelIdPlaceholder: "Klik 'Test & Muat Model' atau ketik Model ID aktif",
      pickActiveModel: "Pilih dari Model Aktif API",
      promptLabel: "Kepribadian / System Prompt (1–2 kalimat santai)",
      historyWindowLabel: "Sliding Window Riwayat (2–20 giliran)",
      rateLimitLabel: "Batas Pesan / Jam (5–120)",
      saveAi: "Simpan Pengaturan AI",
      resetPrompt: "Reset Prompt Default",
      clearHistory: "Bersihkan Riwayat Chat",
      quotaRemaining: (rem, max) => `Sisa kuota pesan jam ini: ${rem}/${max}.`,
    },
    tts: {
      cardTitle: "ElevenLabs TTS (Opsional)",
      statusQuotaTitle: "Status & Kuota Karakter",
      notChecked: "Belum dicek",
      keySaved: "Key Tersimpan",
      fallbackBadge: "Fallback Web Speech",
      shortSummary: "Otomatis fallback ke Web Speech API lokal bila key kosong, offline, atau kredit habis.",
      detailsSummary: "Lihat detail tarif kredit & batasan ElevenLabs",
      detailsBody1: "Jika API key kosong, offline, Voice/Model belum dipilih, atau kredit habis, pet tetap bersuara gratis menggunakan Web Speech API bawaan sistem.",
      detailsBody2: "Catatan resmi ElevenLabs: legacy default voices dihentikan per 31 Des 2026 dan paket Free membatasi Voice Library via API. Model cepat (eleven_flash_v2_5) hemat ~0,5 kredit/karakter, sedangkan eleven_multilingual_v2 / eleven_v3 bertarif 1 kredit/karakter.",
      testLoadVoices: "Test & Muat Suara + Kuota",
      goKeychain: "Isi Key di Tab Kunci API",
      cacheTitle: "Cache MP3 Lokal",
      cacheDesc: "Kalimat berulang diputar dari cache lokal tanpa memotong kredit lagi.",
      clearCache: "Bersihkan Cache MP3",
      settingsTitle: "Pengaturan Suara Pet",
      singleQueueNote: "Antrean tunggal 1 request aktif",
      enableTts: "Aktifkan suara pet saat membalas chat & pengingat",
      muteTts: "Bisukan sementara (Mute)",
      voiceIdLabel: "Voice ID ElevenLabs (Editable / Manual)",
      voiceIdPlaceholder: "Klik 'Test & Muat Suara + Kuota' atau tempel Voice ID",
      pickVoiceLabel: "Pilih dari Daftar Suara Akun (GET /v1/voices)",
      modelIdLabel: "Model ID ElevenLabs (Editable)",
      modelIdPlaceholder: "Pilih dari daftar model atau ketik Model ID aktif (mis. eleven_flash_v2_5)",
      pickModelLabel: "Pilih dari Model TTS Aktif (GET /v1/models)",
      audioTagsLabel: "Kirim audio tags ekspresif ke ElevenLabs (khusus model eleven_v3; tetap dipotong dari bubble)",
      saveTts: "Simpan Pengaturan Suara",
      testSpeak: "Tes Suara Sekarang",
      testSpeakPhrase: "Halo! Suara DesktopPet AI siap menemani kamu kerja.",
    },
    proactive: {
      perceptionTitle: "Persepsi Layar & Kamera Proaktif",
      defaultOff: "Default OFF",
      screenToggle: "Izinkan Lihat Layar (single JPEG di memori, tidak disimpan ke disk)",
      cameraToggle: "Izinkan Lihat Kamera (1 frame JPEG, bukan video streaming)",
      privacySummary: "Lihat detail privasi snapshot & logika [DIAM]",
      privacyDetails: "Kedua izin mati secara default. Foto dikompresi kecil di memori dan langsung dihapus setelah request Gemini selesai. Indikator visual kecil muncul saat snapshot diambil, dan pet memilih [DIAM] tanpa bubble/TTS bila tidak ada hal penting.",
      intervalLabel: "Interval Cek Proaktif (menit, aman 30–60)",
      cooldownLabel: "Cooldown Komentar (menit)",
      intervalWarning: "Peringatan: Interval di bawah 30 menit lebih sering memanggil Gemini & TTS sehingga kuota/kredit cepat habis. Disarankan 30–60 menit.",
      focusToggle: "Aktifkan Pengingat Fokus / Istirahat Berulang (tanpa kamera)",
      focusEveryLabel: "Setiap (menit)",
      focusMsgLabel: "Pesan Pengingat",
      saveProactive: "Simpan Pengaturan Proaktif",
      testNow: "Tes Cek Proaktif Sekarang",
      alarmTitle: "Alarm Jam Tertentu & Snooze",
      snoozeQuickTitle: "Kontrol Snooze Cepat",
      snoozeQuickDesc: "Saat Snooze aktif (atau suara di-Mute), cek proaktif otomatis ditunda.",
      snooze5m: "Snooze 5 Menit",
      snooze30m: "Snooze 30 Menit",
      snoozeClear: "Batalkan Snooze",
      snoozeOff: "Snooze tidak aktif.",
      snoozeUntil: (time) => `Mode Snooze aktif sampai pukul ${time}.`,
      addAlarmTitle: "Tambah Alarm Harian (HH:MM)",
      timeLabel: "Jam",
      labelLabel: "Label Pengingat",
      labelPlaceholder: "Misal: Istirahat mata / Minum air",
      addBtn: "Tambah",
      noAlarms: "Belum ada alarm harian terjadwal.",
      alarmActive: "Aktif setiap hari",
      alarmOff: "Nonaktif",
      turnOff: "Matikan",
      turnOn: "Aktifkan",
    },
    records: {
      tasksTitle: "Timer & Alarm Aktif",
      tasksNote: "Dibuat via tool lokal pet",
      noTasks: "Belum ada timer atau alarm aktif. Coba chat/bicara: \"Setel timer 5 menit buat istirahat\".",
      cancelTask: "Batalkan",
      notesTitle: "Catatan Tersimpan",
      notesNote: "Disimpan lokal oleh fungsi add_note",
      noNotes: "Belum ada catatan. Coba chat/bicara: \"Catat besok beli kopi\".",
      createdPrefix: "Dibuat",
    },
    petWindow: {
      inputPlaceholder: "Ketik atau klik mic...",
      send: "Kirim",
      micTitle: "Bicara langsung (klik untuk mulai/kirim)",
      snooze5m: "Snooze 5m",
      done: "Selesai",
      thinking: "Lagi mikir sebentar...",
      listeningAndThinking: "Lagi dengerin & mikir...",
      listeningTick: (mm, ss) => `Mendengarkan (${mm}:${ss})... Klik mic lagi untuk kirim.`,
      snoozedMsg: "Oke, aku ingatkan lagi 5 menit lagi ya.",
      voiceTooShort: "Suaranya terlalu singkat atau kosong, coba ulang ya.",
      localActionPrefix: "Aksi lokal",
      proactiveLabel: "Cek Proaktif",
    },
    slotLabels: {
      idle: "Diam",
      walk: "Jalan",
      talking: "Bicara",
      thinking: "Berpikir",
      happy: "Senang",
      surprised: "Kaget",
      dragged: "Diseret",
      sleep: "Tidur",
      reminder: "Pengingat",
    },
  },
  en: {
    brandSub: "Local Settings",
    activePetLabel: "Active pet on screen",
    languageLabel: "Language",
    close: "Close",
    cancel: "Cancel",
    save: "Save",
    delete: "Delete",
    nav: {
      gallery: "Pet Gallery",
      ai: "API Keys & AI",
      tts: "Voice (TTS)",
      proactive: "Proactive & Alarms",
      records: "Notes & Reminders",
    },
    tabs: {
      gallery: {
        title: "Character Gallery",
        subtitle: "Pick the built-in mascot, upload PNG/GIF/WebP sprites, or import & export .zip packs.",
      },
      ai: {
        title: "API Keys & AI Brain",
        subtitle: "Store API keys securely in your OS Keychain and configure Gemini model, persona, and limits.",
      },
      tts: {
        title: "Voice & TTS",
        subtitle: "Configure optional ElevenLabs TTS, local MP3 cache, and automatic Web Speech API fallback.",
      },
      proactive: {
        title: "Proactive & Alarms",
        subtitle: "Schedule focus breaks, daily alarms, and opt-in screen/camera snapshots (OFF by default).",
      },
      records: {
        title: "Notes & Reminders",
        subtitle: "Review notes, timers, and alarms created via text chat or direct voice commands.",
      },
    },
    gallery: {
      newPet: "+ New Pet",
      importZip: "Import .zip Pack",
      collectionTitle: "Pet Collection",
      createTitle: "Create PNGTuber Character",
      petNameReq: "Pet Name (Required)",
      petNamePlaceholder: "e.g. Mochi Cat",
      authorOpt: "Creator (Optional)",
      authorPlaceholder: "e.g. You",
      idleImgLabel: "Required Idle Sprite (PNG/GIF/WebP, max 5 MB)",
      pickIdle: "Choose Idle Image",
      noFilePicked: "No file selected",
      activateNow: "Use this pet on screen right away",
      saveCreate: "Save & Create",
      usePet: "Use Pet",
      activeBtn: "Active",
      previewBtn: "Preview",
      editSlotBtn: "Edit Slots",
      exportZip: "Export .zip",
      confirmDelete: "Confirm Delete?",
      activeDot: "Active",
      builtinDot: "Built-in",
      authorPrefix: "By",
      slotsSuffix: "slots",
      facingRight: "Facing Right (Flip)",
      facingLeft: "Facing Left (Flip)",
      builtinSubtitle: "Built-in SVG preset (no asset upload needed).",
      customSubtitlePrefix: "Custom PNGTuber • By",
      previewBuiltinNote: "Showing built-in SVG cat animation.",
      previewFallbackNote: "Empty slot — using idle sprite + CSS animation + icon badge.",
      previewCustomNote: "Showing custom sprite for this slot.",
      builtinHelpSummary: "How to use your own PNG/GIF/WebP character",
      builtinHelpBody: "Click + New Pet to upload transparent sprites (only the idle slot is required), or click Import .zip Pack to load a ready-made pet package.",
      saveInfo: "Save Info",
      requiredDot: "Required",
      optionalDot: "Optional",
      replaceImg: "Replace Image",
      uploadImg: "Upload PNG/GIF/WebP",
      clearSlot: "Clear",
      slotEmptyFallback: "Empty — idle fallback + CSS",
    },
    ai: {
      vaultTitle: "API Key Vault (OS Keychain)",
      vaultNote: "Stored in OS secure storage, never JSON/localStorage",
      geminiKeyTitle: "Google Gemini API Key (Google AI Studio)",
      elevenKeyTitle: "ElevenLabs API Key (Optional — Voice)",
      savedKeychain: "Saved in Keychain",
      notSet: "Not Set",
      optionalEmpty: "Optional / Empty",
      show: "Show",
      hide: "Hide",
      saveKey: "Save Key",
      testLoadModels: "Test & Load Models",
      brainTitle: "Gemini AI Settings",
      modelIdLabel: "Gemini Model ID (Editable, no hardcoding)",
      modelIdPlaceholder: "Click 'Test & Load Models' or enter an active Model ID",
      pickActiveModel: "Pick from Active API Models",
      promptLabel: "Persona / System Prompt (1–2 casual sentences)",
      historyWindowLabel: "History Sliding Window (2–20 turns)",
      rateLimitLabel: "Rate Limit / Hour (5–120)",
      saveAi: "Save AI Settings",
      resetPrompt: "Reset Default Prompt",
      clearHistory: "Clear Chat History",
      quotaRemaining: (rem, max) => `Remaining messages this hour: ${rem}/${max}.`,
    },
    tts: {
      cardTitle: "ElevenLabs TTS (Optional)",
      statusQuotaTitle: "Status & Character Quota",
      notChecked: "Not checked",
      keySaved: "Key Saved",
      fallbackBadge: "Web Speech Fallback",
      shortSummary: "Automatically falls back to local Web Speech API when key is empty, offline, or out of credits.",
      detailsSummary: "Show ElevenLabs credit rates & limitations",
      detailsBody1: "If the API key is empty, offline, Voice/Model is unset, or credits run out, the pet still speaks for free using the built-in OS/browser Web Speech API.",
      detailsBody2: "ElevenLabs notes: legacy default voices retire on Dec 31, 2026 and Free plans restrict Voice Library API access. Fast models (eleven_flash_v2_5) cost ~0.5 credits/char, while eleven_multilingual_v2 / eleven_v3 cost 1 credit/char.",
      testLoadVoices: "Test & Load Voices + Quota",
      goKeychain: "Set Key in API Keys Tab",
      cacheTitle: "Local MP3 Cache",
      cacheDesc: "Repeated phrases replay from local cache at 0 credits.",
      clearCache: "Clear MP3 Cache",
      settingsTitle: "Pet Voice Settings",
      singleQueueNote: "Single-flight 1 active request queue",
      enableTts: "Enable pet voice for chat replies & reminders",
      muteTts: "Mute temporarily",
      voiceIdLabel: "ElevenLabs Voice ID (Editable / Manual)",
      voiceIdPlaceholder: "Click 'Test & Load Voices + Quota' or paste a Voice ID",
      pickVoiceLabel: "Pick from Account Voices (GET /v1/voices)",
      modelIdLabel: "ElevenLabs Model ID (Editable)",
      modelIdPlaceholder: "Pick from loaded models or enter an active Model ID (e.g. eleven_flash_v2_5)",
      pickModelLabel: "Pick from Active TTS Models (GET /v1/models)",
      audioTagsLabel: "Send expressive audio tags to ElevenLabs (for eleven_v3; always stripped from bubbles)",
      saveTts: "Save Voice Settings",
      testSpeak: "Test Voice Now",
      testSpeakPhrase: "Hello! DesktopPet AI voice is ready to keep you company.",
    },
    proactive: {
      perceptionTitle: "Proactive Screen & Camera Perception",
      defaultOff: "Default OFF",
      screenToggle: "Allow Screen Snapshot (small in-memory JPEG, never saved to disk)",
      cameraToggle: "Allow Camera Snapshot (single JPEG frame, no video streaming)",
      privacySummary: "Show snapshot privacy & [DIAM] silence details",
      privacyDetails: "Both permissions are OFF by default. Images are compressed in RAM and discarded immediately after the Gemini request. A small visual indicator blinks during capture, and the pet stays silent ([DIAM]) when nothing notable is happening.",
      intervalLabel: "Proactive Check Interval (minutes, safe 30–60)",
      cooldownLabel: "Comment Cooldown (minutes)",
      intervalWarning: "Warning: Intervals under 30 minutes call Gemini & TTS more frequently and may use credits faster. 30–60 minutes is recommended.",
      focusToggle: "Enable Repeating Focus / Break Reminder (no camera)",
      focusEveryLabel: "Every (minutes)",
      focusMsgLabel: "Reminder Message",
      saveProactive: "Save Proactive Settings",
      testNow: "Test Proactive Check Now",
      alarmTitle: "Daily Alarms & Snooze",
      snoozeQuickTitle: "Quick Snooze Controls",
      snoozeQuickDesc: "While snoozed (or muted), proactive checks are paused automatically.",
      snooze5m: "Snooze 5 Min",
      snooze30m: "Snooze 30 Min",
      snoozeClear: "Clear Snooze",
      snoozeOff: "Snooze is off.",
      snoozeUntil: (time) => `Snoozed until ${time}.`,
      addAlarmTitle: "Add Daily Alarm (HH:MM)",
      timeLabel: "Time",
      labelLabel: "Reminder Label",
      labelPlaceholder: "e.g. Stretch & drink water",
      addBtn: "Add",
      noAlarms: "No daily alarms scheduled yet.",
      alarmActive: "Active daily",
      alarmOff: "Paused",
      turnOff: "Pause",
      turnOn: "Enable",
    },
    records: {
      tasksTitle: "Active Timers & Alarms",
      tasksNote: "Created via pet local tools",
      noTasks: "No active timers or alarms. Try asking: \"Set a 5 minute break timer\".",
      cancelTask: "Cancel",
      notesTitle: "Saved Notes",
      notesNote: "Stored locally via add_note",
      noNotes: "No saved notes yet. Try asking: \"Add a note to buy coffee tomorrow\".",
      createdPrefix: "Created",
    },
    petWindow: {
      inputPlaceholder: "Type or click mic...",
      send: "Send",
      micTitle: "Talk directly (click to start/send)",
      snooze5m: "Snooze 5m",
      done: "Done",
      thinking: "Thinking...",
      listeningAndThinking: "Listening & thinking...",
      listeningTick: (mm, ss) => `Listening (${mm}:${ss})... Click mic again to send.`,
      snoozedMsg: "Okay, I'll remind you again in 5 minutes.",
      voiceTooShort: "Audio was too short or empty, please try again.",
      localActionPrefix: "Local action",
      proactiveLabel: "Proactive Check",
    },
    slotLabels: {
      idle: "Idle",
      walk: "Walk",
      talking: "Talk",
      thinking: "Think",
      happy: "Happy",
      surprised: "Surprised",
      dragged: "Dragged",
      sleep: "Sleep",
      reminder: "Reminder",
    },
  },
};

export function getCopy(lang: UiLang): UiCopy {
  return COPY[lang];
}
