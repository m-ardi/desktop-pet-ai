import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCopy, getSavedLang, setSavedLang, type UiLang } from "./i18n";
import { PetStageRenderer } from "./pet-renderer";
import { renderCatMascotMarkup } from "./pet-svg";
import { TtsAudioPlayer } from "./tts-player";
import "./fonts/font.css";
import "./styles.css";
import "./settings.css";
import {
  PET_SLOT_LIST,
  type ActivePetPayload,
  type AiSettingsPayload,
  type ApiKeyStatuses,
  type ElevenLabsModelInfo,
  type ElevenLabsTestResult,
  type ElevenLabsVoiceInfo,
  type GeminiModelInfo,
  type GeminiTestResult,
  type LocalNote,
  type LocalTaskItem,
  type PetDetailPayload,
  type PetDirection,
  type PetSlotName,
  type PetSummary,
  type PetVisualState,
  type ProactiveSettings,
  type ProactiveSettingsPayload,
  type TtsCacheStats,
  type TtsSettings,
  type TtsSettingsPayload,
} from "./types";

type ActiveTab = "gallery" | "ai" | "tts" | "proactive" | "records";

const IMAGE_FILTERS = [
  { name: "Gambar PNGTuber (PNG, GIF, WebP)", extensions: ["png", "gif", "webp"] },
];

const ZIP_FILTERS = [{ name: "Paket Pet (.zip)", extensions: ["zip"] }];

interface SettingsViewState {
  lang: UiLang;
  activeTab: ActiveTab;
  pets: PetSummary[];
  selectedId: string;
  selectedDetail: PetDetailPayload | null;
  previewState: PetVisualState;
  previewFacing: PetDirection;
  showCreatePanel: boolean;
  pendingCreateIdlePath: string | null;
  confirmDeleteId: string | null;
  aiPayload: AiSettingsPayload | null;
  geminiModels: GeminiModelInfo[];
  geminiVisible: boolean;
  elevenVisible: boolean;
  ttsPayload: TtsSettingsPayload | null;
  elevenVoices: ElevenLabsVoiceInfo[];
  elevenModels: ElevenLabsModelInfo[];
  proactivePayload: ProactiveSettingsPayload | null;
  notes: LocalNote[];
  tasks: LocalTaskItem[];
  busy: boolean;
}

const state: SettingsViewState = {
  lang: getSavedLang(),
  activeTab: "gallery",
  pets: [],
  selectedId: "builtin-cat",
  selectedDetail: null,
  previewState: "idle",
  previewFacing: "right",
  showCreatePanel: false,
  pendingCreateIdlePath: null,
  confirmDeleteId: null,
  aiPayload: null,
  geminiModels: [],
  geminiVisible: false,
  elevenVisible: false,
  ttsPayload: null,
  elevenVoices: [],
  elevenModels: [],
  proactivePayload: null,
  notes: [],
  tasks: [],
  busy: false,
};

let previewRenderer: PetStageRenderer | null = null;
const settingsTtsPlayer = new TtsAudioPlayer({
  onStatusInfo: (info) => setStatus("info", info),
});

function setStatus(kind: "info" | "success" | "error", text: string): void {
  const banner = document.getElementById("status-banner");
  const msg = document.getElementById("status-text");
  if (!banner || !msg) return;
  banner.className = `status-banner ${kind}`;
  msg.textContent = text;
  banner.hidden = false;
}

function clearStatus(): void {
  const banner = document.getElementById("status-banner");
  if (banner) {
    banner.hidden = true;
  }
}

function errorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return "Terjadi kesalahan yang tidak terduga.";
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fileBasename(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] || path;
}

async function refreshData(preferredId?: string): Promise<void> {
  const [pets, aiPayload, ttsPayload, proactivePayload, notes, tasks] = await Promise.all([
    invoke<PetSummary[]>("list_pets"),
    invoke<AiSettingsPayload>("get_ai_settings_payload"),
    invoke<TtsSettingsPayload>("get_tts_settings_payload"),
    invoke<ProactiveSettingsPayload>("get_proactive_settings_payload"),
    invoke<LocalNote[]>("list_notes"),
    invoke<LocalTaskItem[]>("list_tasks"),
  ]);
  state.pets = pets;
  state.aiPayload = aiPayload;
  state.ttsPayload = ttsPayload;
  state.proactivePayload = proactivePayload;
  state.notes = notes;
  state.tasks = tasks;

  const targetId =
    preferredId && pets.some((p) => p.id === preferredId)
      ? preferredId
      : pets.some((p) => p.id === state.selectedId)
        ? state.selectedId
        : pets.find((p) => p.isActive)?.id ?? "builtin-cat";

  state.selectedId = targetId;
  state.selectedDetail = await invoke<PetDetailPayload>("get_pet_detail", {
    petId: targetId,
  });

  renderAll();
}

function renderAll(): void {
  renderTabs();
  renderCreatePanel();
  renderGallery();
  renderDetailPanel();
  renderAiTab();
  renderTtsTab();
  renderProactiveTab();
  renderRecordsTab();
}

function renderTabs(): void {
  const c = getCopy(state.lang);
  const tabBtns = document.querySelectorAll<HTMLElement>("[data-tab]");
  tabBtns.forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.tab === state.activeTab);
  });

  const langBtns = document.querySelectorAll<HTMLElement>("[data-lang]");
  langBtns.forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.lang === state.lang);
  });

  const galleryPanel = document.getElementById("tab-gallery");
  const aiPanel = document.getElementById("tab-ai");
  const ttsPanel = document.getElementById("tab-tts");
  const proactivePanel = document.getElementById("tab-proactive");
  const recordsPanel = document.getElementById("tab-records");
  if (galleryPanel) galleryPanel.hidden = state.activeTab !== "gallery";
  if (aiPanel) aiPanel.hidden = state.activeTab !== "ai";
  if (ttsPanel) ttsPanel.hidden = state.activeTab !== "tts";
  if (proactivePanel) proactivePanel.hidden = state.activeTab !== "proactive";
  if (recordsPanel) recordsPanel.hidden = state.activeTab !== "records";

  const galleryActions = document.getElementById("gallery-topbar-actions");
  if (galleryActions) {
    galleryActions.hidden = state.activeTab !== "gallery";
  }

  const pageTitle = document.getElementById("page-title");
  const pageSubtitle = document.getElementById("page-subtitle");
  const meta = c.tabs[state.activeTab];
  if (pageTitle) pageTitle.textContent = meta.title;
  if (pageSubtitle) pageSubtitle.textContent = meta.subtitle;

  const activePetNameEl = document.getElementById("sidebar-active-pet");
  if (activePetNameEl) {
    const active = state.pets.find((p) => p.isActive);
    activePetNameEl.textContent = active ? active.name : "Kucing Mungil (Bawaan)";
  }
}

function renderCreatePanel(): void {
  const c = getCopy(state.lang);
  const panel = document.getElementById("create-panel");
  const fileLabel = document.getElementById("create-idle-label");
  if (!panel || !fileLabel) return;

  panel.hidden = !state.showCreatePanel;
  fileLabel.textContent = state.pendingCreateIdlePath
    ? fileBasename(state.pendingCreateIdlePath)
    : c.gallery.noFilePicked;
}

function renderGallery(): void {
  const c = getCopy(state.lang);
  const listEl = document.getElementById("gallery-list");
  if (!listEl) return;

  listEl.innerHTML = state.pets
    .map((pet) => {
      const selectedClass = pet.id === state.selectedId ? "is-selected" : "";
      const thumbMarkup = pet.isBuiltin
        ? renderCatMascotMarkup()
        : pet.idleDataUrl
          ? `<img src="${pet.idleDataUrl}" alt="${escapeHtml(pet.name)}" />`
          : `<span class="muted-note">?</span>`;

      const activeBadge = pet.isActive
        ? `<span class="badge badge-active">${escapeHtml(c.gallery.activeDot)}</span>`
        : "";
      const builtinBadge = pet.isBuiltin
        ? `<span class="badge badge-builtin">${escapeHtml(c.gallery.builtinDot)}</span>`
        : "";

      const confirmDeleting = state.confirmDeleteId === pet.id;
      const customActions = pet.isBuiltin
        ? ""
        : `
          <button type="button" class="btn btn-sm" data-action="export" data-id="${escapeHtml(pet.id)}">${escapeHtml(c.gallery.exportZip)}</button>
          ${
            confirmDeleting
              ? `<button type="button" class="btn btn-sm btn-danger" data-action="confirm-delete" data-id="${escapeHtml(pet.id)}">${escapeHtml(c.gallery.confirmDelete)}</button>
                 <button type="button" class="btn btn-sm" data-action="cancel-delete">${escapeHtml(c.cancel)}</button>`
              : `<button type="button" class="btn btn-sm btn-danger" data-action="ask-delete" data-id="${escapeHtml(pet.id)}">${escapeHtml(c.delete)}</button>`
          }
        `;

      return `
        <article class="pet-card ${selectedClass}" data-card-id="${escapeHtml(pet.id)}">
          <div class="pet-thumb">${thumbMarkup}</div>
          <div class="pet-card-info">
            <div class="pet-card-title-row">
              <span class="pet-card-name">${escapeHtml(pet.name)}</span>
              ${activeBadge}
              ${builtinBadge}
            </div>
            <div class="pet-card-meta">
              ${escapeHtml(c.gallery.authorPrefix)}: ${escapeHtml(pet.author)} • ${pet.slotCount}/9 ${escapeHtml(c.gallery.slotsSuffix)}
            </div>
            <div class="pet-card-actions">
              <button
                type="button"
                class="btn btn-sm ${pet.isActive ? "" : "btn-primary"}"
                data-action="activate"
                data-id="${escapeHtml(pet.id)}"
                ${pet.isActive ? "disabled" : ""}
              >
                ${pet.isActive ? escapeHtml(c.gallery.activeBtn) : escapeHtml(c.gallery.usePet)}
              </button>
              <button type="button" class="btn btn-sm" data-action="inspect" data-id="${escapeHtml(pet.id)}">
                ${pet.isBuiltin ? escapeHtml(c.gallery.previewBtn) : escapeHtml(c.gallery.editSlotBtn)}
              </button>
              ${customActions}
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderDetailPanel(): void {
  const c = getCopy(state.lang);
  const detail = state.selectedDetail;
  const titleEl = document.getElementById("detail-title");
  const subtitleEl = document.getElementById("detail-subtitle");
  const previewWrap = document.getElementById("preview-stage-host");
  const previewNoteEl = document.getElementById("preview-fallback-note");
  const pillsEl = document.getElementById("preview-pills");
  const facingBtn = document.getElementById("btn-toggle-facing");
  const metaForm = document.getElementById("meta-edit-form");
  const slotsSection = document.getElementById("slots-section");

  if (
    !detail ||
    !titleEl ||
    !subtitleEl ||
    !previewWrap ||
    !previewNoteEl ||
    !pillsEl ||
    !facingBtn ||
    !metaForm ||
    !slotsSection
  ) {
    return;
  }

  titleEl.textContent = detail.name;
  subtitleEl.textContent = detail.isBuiltin
    ? c.gallery.builtinSubtitle
    : `${c.gallery.customSubtitlePrefix}: ${detail.author}`;

  const payload: ActivePetPayload = {
    id: detail.id,
    name: detail.name,
    isBuiltin: detail.isBuiltin,
    slots: detail.slots,
  };

  if (!previewRenderer) {
    previewRenderer = new PetStageRenderer(previewWrap, payload);
  } else {
    previewRenderer.setPet(payload);
  }
  previewRenderer.setState(state.previewState, state.previewFacing);

  facingBtn.textContent =
    state.previewFacing === "right" ? c.gallery.facingRight : c.gallery.facingLeft;

  if (detail.isBuiltin) {
    previewNoteEl.textContent = c.gallery.previewBuiltinNote;
  } else if (previewRenderer.getIsUsingFallback()) {
    previewNoteEl.textContent = c.gallery.previewFallbackNote;
  } else {
    previewNoteEl.textContent = c.gallery.previewCustomNote;
  }

  pillsEl.innerHTML = PET_SLOT_LIST.map((slot) => {
    const active = slot.visualState === state.previewState ? "is-active" : "";
    const label = c.slotLabels[slot.visualState] ?? slot.badgeLabel;
    return `
      <button
        type="button"
        class="pill-btn ${active}"
        data-preview-state="${slot.visualState}"
      >
        ${escapeHtml(label)}
      </button>
    `;
  }).join("");

  if (detail.isBuiltin) {
    metaForm.hidden = true;
    slotsSection.innerHTML = `
      <details class="info-disclosure">
        <summary>${escapeHtml(c.gallery.builtinHelpSummary)}</summary>
        <div class="info-disclosure-body">
          <p class="muted-note">${escapeHtml(c.gallery.builtinHelpBody)}</p>
        </div>
      </details>
    `;
    return;
  }

  metaForm.hidden = false;
  const nameInput = document.getElementById("edit-pet-name") as HTMLInputElement | null;
  const authorInput = document.getElementById("edit-pet-author") as HTMLInputElement | null;
  if (nameInput) nameInput.value = detail.name;
  if (authorInput) authorInput.value = detail.author;

  slotsSection.innerHTML = `
    <div class="slots-grid">
      ${PET_SLOT_LIST.map((slot) => {
        const src = detail.slots[slot.key];
        const badge = slot.required
          ? `<span class="badge badge-required">${escapeHtml(c.gallery.requiredDot)}</span>`
          : `<span class="badge badge-optional">${escapeHtml(c.gallery.optionalDot)}</span>`;

        const previewMarkup = src
          ? `<img src="${src}" alt="${escapeHtml(slot.label)}" />`
          : `<span class="slot-empty-text">${escapeHtml(c.gallery.slotEmptyFallback)} (${escapeHtml(slot.badgeIcon)})</span>`;

        const clearBtn =
          !slot.required && src
            ? `<button type="button" class="btn btn-sm btn-danger" data-slot-clear="${slot.key}">${escapeHtml(c.gallery.clearSlot)}</button>`
            : "";

        return `
          <div class="slot-card">
            <div class="slot-top">
              <span class="slot-name">${escapeHtml(c.slotLabels[slot.visualState] ?? slot.label)}</span>
              ${badge}
            </div>
            <div class="slot-preview">${previewMarkup}</div>
            <div class="muted-note">${escapeHtml(slot.hint)}</div>
            <div class="slot-actions">
              <button type="button" class="btn btn-sm" data-slot-upload="${slot.key}">
                ${src ? escapeHtml(c.gallery.replaceImg) : escapeHtml(c.gallery.uploadImg)}
              </button>
              ${clearBtn}
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

async function handlePickCreateIdle(): Promise<void> {
  const picked = await open({
    multiple: false,
    directory: false,
    title: "Pilih Gambar Idle (Wajib)",
    filters: IMAGE_FILTERS,
  });
  if (typeof picked === "string") {
    state.pendingCreateIdlePath = picked;
    renderCreatePanel();
  }
}

async function handleCreateSubmit(e: Event): Promise<void> {
  e.preventDefault();
  if (state.busy) return;

  const nameEl = document.getElementById("create-name") as HTMLInputElement | null;
  const authorEl = document.getElementById("create-author") as HTMLInputElement | null;
  const activateEl = document.getElementById("create-activate") as HTMLInputElement | null;

  const name = nameEl?.value.trim() ?? "";
  const author = authorEl?.value.trim() ?? "";
  const idlePath = state.pendingCreateIdlePath;

  if (!name) {
    setStatus("error", "Nama pet wajib diisi terlebih dahulu.");
    return;
  }
  if (!idlePath) {
    setStatus("error", "Silakan pilih gambar wajib untuk slot 'idle' (PNG/GIF/WebP).");
    return;
  }

  state.busy = true;
  try {
    const created = await invoke<PetDetailPayload>("create_custom_pet_from_path", {
      name,
      author,
      idleFilePath: idlePath,
    });

    if (activateEl?.checked) {
      await invoke("select_active_pet", { petId: created.id });
    }

    if (nameEl) nameEl.value = "";
    if (authorEl) authorEl.value = "";
    state.pendingCreateIdlePath = null;
    state.showCreatePanel = false;
    await refreshData(created.id);
    setStatus("success", `Karakter "${created.name}" berhasil dibuat.`);
  } catch (err) {
    setStatus("error", errorMessage(err));
  } finally {
    state.busy = false;
  }
}

async function handleImportZip(): Promise<void> {
  if (state.busy) return;
  const picked = await open({
    multiple: false,
    directory: false,
    title: "Import Paket Pet (.zip)",
    filters: ZIP_FILTERS,
  });
  if (typeof picked !== "string") return;

  state.busy = true;
  try {
    const imported = await invoke<PetDetailPayload>("import_pet_zip", {
      zipPath: picked,
    });
    await invoke("select_active_pet", { petId: imported.id });
    await refreshData(imported.id);
    setStatus(
      "success",
      `Paket "${imported.name}" berhasil diimpor dan langsung diaktifkan.`,
    );
  } catch (err) {
    setStatus("error", errorMessage(err));
  } finally {
    state.busy = false;
  }
}

async function handleExportZip(petId: string): Promise<void> {
  if (state.busy) return;
  const pet = state.pets.find((p) => p.id === petId);
  const safeSlug = (pet?.name ?? "desktop-pet")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "desktop-pet";

  const dest = await save({
    title: "Simpan Paket Pet (.zip)",
    defaultPath: `${safeSlug}.zip`,
    filters: ZIP_FILTERS,
  });
  if (!dest) return;

  state.busy = true;
  try {
    await invoke("export_pet_zip", { petId, destZipPath: dest });
    setStatus("success", `Paket "${pet?.name ?? petId}" berhasil diekspor ke ${fileBasename(dest)}.`);
  } catch (err) {
    setStatus("error", errorMessage(err));
  } finally {
    state.busy = false;
  }
}

async function handleUploadSlot(slot: PetSlotName): Promise<void> {
  if (state.busy || !state.selectedDetail || state.selectedDetail.isBuiltin) return;
  const picked = await open({
    multiple: false,
    directory: false,
    title: `Pilih Gambar untuk Slot "${slot}"`,
    filters: IMAGE_FILTERS,
  });
  if (typeof picked !== "string") return;

  state.busy = true;
  try {
    const updated = await invoke<PetDetailPayload>("upload_pet_slot_from_path", {
      petId: state.selectedDetail.id,
      slot,
      filePath: picked,
    });
    state.selectedDetail = updated;
    await refreshData(updated.id);
    setStatus("success", `Slot "${slot}" berhasil diperbarui.`);
  } catch (err) {
    setStatus("error", errorMessage(err));
  } finally {
    state.busy = false;
  }
}

async function handleClearSlot(slot: PetSlotName): Promise<void> {
  if (state.busy || !state.selectedDetail || state.selectedDetail.isBuiltin) return;

  state.busy = true;
  try {
    const updated = await invoke<PetDetailPayload>("remove_pet_slot", {
      petId: state.selectedDetail.id,
      slot,
    });
    state.selectedDetail = updated;
    await refreshData(updated.id);
    setStatus("info", `Slot "${slot}" dikosongkan dan memakai fallback idle + CSS.`);
  } catch (err) {
    setStatus("error", errorMessage(err));
  } finally {
    state.busy = false;
  }
}

function renderAiTab(): void {
  const c = getCopy(state.lang);
  const payload = state.aiPayload;
  if (!payload) return;

  const geminiBadge = document.getElementById("gemini-key-badge");
  const elevenBadge = document.getElementById("eleven-key-badge");
  const geminiInput = document.getElementById("gemini-key-input") as HTMLInputElement | null;
  const elevenInput = document.getElementById("eleven-key-input") as HTMLInputElement | null;
  const geminiToggle = document.getElementById("btn-toggle-gemini-key");
  const elevenToggle = document.getElementById("btn-toggle-eleven-key");

  if (geminiBadge) {
    geminiBadge.className = `badge ${payload.keyStatuses.hasGeminiKey ? "badge-active" : "badge-optional"}`;
    geminiBadge.textContent = payload.keyStatuses.hasGeminiKey ? c.ai.savedKeychain : c.ai.notSet;
  }
  if (elevenBadge) {
    elevenBadge.className = `badge ${payload.keyStatuses.hasElevenlabsKey ? "badge-active" : "badge-optional"}`;
    elevenBadge.textContent = payload.keyStatuses.hasElevenlabsKey ? c.ai.savedKeychain : c.ai.optionalEmpty;
  }

  if (geminiInput) {
    geminiInput.type = state.geminiVisible ? "text" : "password";
    geminiInput.placeholder = payload.keyStatuses.hasGeminiKey
      ? state.lang === "en"
        ? "Saved securely (type new key or click Show)"
        : "Key tersimpan aman (ketik baru atau klik Tampilkan)"
      : state.lang === "en"
        ? "Paste Gemini API key from Google AI Studio"
        : "Tempel Gemini API key dari Google AI Studio";
  }
  if (elevenInput) {
    elevenInput.type = state.elevenVisible ? "text" : "password";
    elevenInput.placeholder = payload.keyStatuses.hasElevenlabsKey
      ? state.lang === "en"
        ? "Saved securely in OS Keychain"
        : "Key tersimpan aman di Keychain OS"
      : state.lang === "en"
        ? "Optional — for ElevenLabs voice"
        : "Opsional — untuk suara ElevenLabs";
  }
  if (geminiToggle) {
    geminiToggle.textContent = state.geminiVisible ? c.ai.hide : c.ai.show;
  }
  if (elevenToggle) {
    elevenToggle.textContent = state.elevenVisible ? c.ai.hide : c.ai.show;
  }

  const modelInput = document.getElementById("ai-model-id") as HTMLInputElement | null;
  const promptInput = document.getElementById("ai-system-prompt") as HTMLTextAreaElement | null;
  const windowInput = document.getElementById("ai-history-window") as HTMLInputElement | null;
  const rateInput = document.getElementById("ai-rate-limit") as HTMLInputElement | null;
  const quotaNote = document.getElementById("ai-quota-note");

  if (modelInput && document.activeElement !== modelInput) {
    modelInput.value = payload.settings.modelId;
  }
  if (promptInput && document.activeElement !== promptInput) {
    promptInput.value = payload.settings.systemPrompt;
  }
  if (windowInput && document.activeElement !== windowInput) {
    windowInput.value = String(payload.settings.historyWindow);
  }
  if (rateInput && document.activeElement !== rateInput) {
    rateInput.value = String(payload.settings.rateLimitPerHour);
  }
  if (quotaNote) {
    quotaNote.textContent = c.ai.quotaRemaining(payload.remainingQuota, payload.settings.rateLimitPerHour);
  }

  const modelSelect = document.getElementById("gemini-models-select") as HTMLSelectElement | null;
  const modelSelectWrap = document.getElementById("gemini-models-wrap");
  if (modelSelect && modelSelectWrap) {
    if (state.geminiModels.length === 0) {
      modelSelectWrap.hidden = true;
    } else {
      modelSelectWrap.hidden = false;
      const selectHint =
        state.lang === "en"
          ? `-- Pick from ${state.geminiModels.length} active models --`
          : `-- Pilih dari ${state.geminiModels.length} model aktif --`;
      modelSelect.innerHTML = [
        `<option value="">${selectHint}</option>`,
        ...state.geminiModels.map((m) => {
          const label = m.displayName ? `${m.id} — ${m.displayName}` : m.id;
          const selected = m.id === payload.settings.modelId ? "selected" : "";
          return `<option value="${escapeHtml(m.id)}" ${selected}>${escapeHtml(label)}</option>`;
        }),
      ].join("");
    }
  }
}

function renderTtsTab(): void {
  const c = getCopy(state.lang);
  const payload = state.ttsPayload;
  if (!payload) return;

  const keyBadge = document.getElementById("tts-key-badge");
  const subNote = document.getElementById("tts-sub-note");
  const cacheNote = document.getElementById("tts-cache-note");

  if (keyBadge) {
    keyBadge.className = `badge ${payload.hasElevenlabsKey ? "badge-active" : "badge-optional"}`;
    keyBadge.textContent = payload.hasElevenlabsKey ? c.tts.keySaved : c.tts.fallbackBadge;
  }

  if (subNote) {
    if (payload.lastSubscription) {
      const s = payload.lastSubscription;
      subNote.textContent =
        state.lang === "en"
          ? `Plan: ${s.tier || "active"} • ${s.remainingCharacters}/${s.characterLimit} chars left`
          : `Paket: ${s.tier || "aktif"} • Sisa ${s.remainingCharacters}/${s.characterLimit} karakter`;
    } else if (payload.hasElevenlabsKey) {
      subNote.textContent =
        state.lang === "en"
          ? "Click 'Test & Load Voices + Quota' to check credits"
          : "Klik 'Test & Muat Suara + Kuota' untuk cek kredit";
    } else {
      subNote.textContent =
        state.lang === "en"
          ? "No key set (using Web Speech API)"
          : "Key belum diisi (memakai Web Speech API)";
    }
  }

  if (cacheNote) {
    const kb = Math.round(payload.cacheStats.totalBytes / 1024);
    cacheNote.textContent = `${payload.cacheStats.fileCount} ${state.lang === "en" ? "files" : "file"} (${kb} KB)`;
  }

  const enabledEl = document.getElementById("tts-enabled") as HTMLInputElement | null;
  const mutedEl = document.getElementById("tts-muted") as HTMLInputElement | null;
  const voiceEl = document.getElementById("tts-voice-id") as HTMLInputElement | null;
  const modelEl = document.getElementById("tts-model-id") as HTMLInputElement | null;
  const audioTagsEl = document.getElementById("tts-audio-tags") as HTMLInputElement | null;

  if (enabledEl) enabledEl.checked = payload.settings.enabled;
  if (mutedEl) mutedEl.checked = payload.settings.muted;
  if (audioTagsEl) audioTagsEl.checked = payload.settings.useAudioTags;
  if (voiceEl && document.activeElement !== voiceEl) {
    voiceEl.value = payload.settings.voiceId;
  }
  if (modelEl && document.activeElement !== modelEl) {
    modelEl.value = payload.settings.modelId;
  }

  const voicesWrap = document.getElementById("eleven-voices-wrap");
  const voicesSelect = document.getElementById("eleven-voices-select") as HTMLSelectElement | null;
  if (voicesWrap && voicesSelect) {
    if (state.elevenVoices.length === 0) {
      voicesWrap.hidden = true;
    } else {
      voicesWrap.hidden = false;
      const hint =
        state.lang === "en"
          ? `-- Pick from ${state.elevenVoices.length} ElevenLabs voices --`
          : `-- Pilih dari ${state.elevenVoices.length} suara ElevenLabs --`;
      voicesSelect.innerHTML = [
        `<option value="">${hint}</option>`,
        ...state.elevenVoices.map((v) => {
          const cat = v.category ? ` (${v.category})` : "";
          const selected = v.voiceId === payload.settings.voiceId ? "selected" : "";
          return `<option value="${escapeHtml(v.voiceId)}" ${selected}>${escapeHtml(v.name + cat)} — ${escapeHtml(v.voiceId)}</option>`;
        }),
      ].join("");
    }
  }

  const modelsWrap = document.getElementById("eleven-models-wrap");
  const modelsSelect = document.getElementById("eleven-models-select") as HTMLSelectElement | null;
  if (modelsWrap && modelsSelect) {
    if (state.elevenModels.length === 0) {
      modelsWrap.hidden = true;
    } else {
      modelsWrap.hidden = false;
      const hint =
        state.lang === "en"
          ? `-- Pick from ${state.elevenModels.length} active TTS models --`
          : `-- Pilih dari ${state.elevenModels.length} model TTS aktif --`;
      modelsSelect.innerHTML = [
        `<option value="">${hint}</option>`,
        ...state.elevenModels.map((m) => {
          const selected = m.modelId === payload.settings.modelId ? "selected" : "";
          return `<option value="${escapeHtml(m.modelId)}" ${selected}>${escapeHtml(m.modelId)} — ${escapeHtml(m.name)}</option>`;
        }),
      ].join("");
    }
  }
}

function renderProactiveTab(): void {
  const c = getCopy(state.lang);
  const payload = state.proactivePayload;
  if (!payload) return;
  const s = payload.settings;

  const screenEl = document.getElementById("pro-screen-enabled") as HTMLInputElement | null;
  const cameraEl = document.getElementById("pro-camera-enabled") as HTMLInputElement | null;
  const intervalEl = document.getElementById("pro-interval-min") as HTMLInputElement | null;
  const cooldownEl = document.getElementById("pro-cooldown-min") as HTMLInputElement | null;
  const intervalWarn = document.getElementById("pro-interval-warning");

  const focusEnEl = document.getElementById("focus-enabled") as HTMLInputElement | null;
  const focusIntEl = document.getElementById("focus-interval-min") as HTMLInputElement | null;
  const focusMsgEl = document.getElementById("focus-message") as HTMLInputElement | null;
  const snoozeNote = document.getElementById("pro-snooze-note");

  if (screenEl) screenEl.checked = s.screenSnapshotEnabled;
  if (cameraEl) cameraEl.checked = s.cameraSnapshotEnabled;
  if (intervalEl && document.activeElement !== intervalEl) {
    intervalEl.value = String(s.proactiveIntervalMinutes);
  }
  if (cooldownEl && document.activeElement !== cooldownEl) {
    cooldownEl.value = String(s.cooldownMinutes);
  }
  if (intervalWarn) {
    const curVal = Number(intervalEl?.value ?? s.proactiveIntervalMinutes);
    intervalWarn.hidden = curVal >= 30;
  }

  if (focusEnEl) focusEnEl.checked = s.focusReminderEnabled;
  if (focusIntEl && document.activeElement !== focusIntEl) {
    focusIntEl.value = String(s.focusIntervalMinutes);
  }
  if (focusMsgEl && document.activeElement !== focusMsgEl) {
    focusMsgEl.value = s.focusMessage;
  }

  if (snoozeNote) {
    if (payload.isSnoozed && payload.snoozeUntilEpochMs > Date.now()) {
      const until = new Date(payload.snoozeUntilEpochMs).toLocaleTimeString(
        state.lang === "en" ? "en-US" : "id-ID",
        { hour: "2-digit", minute: "2-digit" },
      );
      snoozeNote.textContent = c.proactive.snoozeUntil(until);
    } else {
      snoozeNote.textContent = c.proactive.snoozeOff;
    }
  }

  const alarmsList = document.getElementById("daily-alarms-list");
  if (alarmsList) {
    if (s.dailyAlarms.length === 0) {
      alarmsList.innerHTML = `<p class="muted-note">${escapeHtml(c.proactive.noAlarms)}</p>`;
    } else {
      alarmsList.innerHTML = s.dailyAlarms
        .map(
          (a) => `
            <div class="record-item">
              <div class="record-main">
                <div class="record-title">${escapeHtml(a.timeHhmm)} — ${escapeHtml(a.label)}</div>
                <div class="record-sub">${a.enabled ? escapeHtml(c.proactive.alarmActive) : escapeHtml(c.proactive.alarmOff)}</div>
              </div>
              <div class="topbar-actions">
                <button type="button" class="btn btn-sm" data-toggle-daily-alarm="${escapeHtml(a.id)}">
                  ${a.enabled ? escapeHtml(c.proactive.turnOff) : escapeHtml(c.proactive.turnOn)}
                </button>
                <button type="button" class="btn btn-sm btn-danger" data-delete-daily-alarm="${escapeHtml(a.id)}">
                  ${escapeHtml(c.delete)}
                </button>
              </div>
            </div>
          `,
        )
        .join("");
    }
  }
}

function renderRecordsTab(): void {
  const c = getCopy(state.lang);
  const notesList = document.getElementById("notes-list");
  const tasksList = document.getElementById("tasks-list");

  if (notesList) {
    if (state.notes.length === 0) {
      notesList.innerHTML = `<p class="muted-note">${escapeHtml(c.records.noNotes)}</p>`;
    } else {
      notesList.innerHTML = state.notes
        .map((n) => {
          const dt = new Date(n.createdAt).toLocaleString(
            state.lang === "en" ? "en-US" : "id-ID",
          );
          return `
            <div class="record-item">
              <div class="record-main">
                <div class="record-title">${escapeHtml(n.content)}</div>
                <div class="record-sub">${escapeHtml(c.records.createdPrefix)}: ${escapeHtml(dt)}</div>
              </div>
              <button type="button" class="btn btn-sm btn-danger" data-delete-note="${escapeHtml(n.id)}">${escapeHtml(c.delete)}</button>
            </div>
          `;
        })
        .join("");
    }
  }

  if (tasksList) {
    if (state.tasks.length === 0) {
      tasksList.innerHTML = `<p class="muted-note">${escapeHtml(c.records.noTasks)}</p>`;
    } else {
      tasksList.innerHTML = state.tasks
        .map((t) => {
          const kindLabel = t.kind === "alarm" ? "Alarm" : "Timer";
          return `
            <div class="record-item">
              <div class="record-main">
                <div class="record-title">${escapeHtml(t.label)}</div>
                <div class="record-sub">${kindLabel} • ${escapeHtml(t.displayTime)}</div>
              </div>
              <button type="button" class="btn btn-sm btn-danger" data-cancel-task="${escapeHtml(t.id)}">${escapeHtml(c.records.cancelTask)}</button>
            </div>
          `;
        })
        .join("");
    }
  }
}

function buildShell(): void {
  const c = getCopy(state.lang);
  const root = document.getElementById("settings-app");
  if (!root) {
    throw new Error("Elemen #settings-app tidak ditemukan.");
  }

  root.innerHTML = `
    <div class="settings-layout">
      <aside class="sidebar">
        <div class="sidebar-brand">
          <span class="brand-mark" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 5c.67 0 1.35.09 2 .26 1.78-2 5.03-2.84 6.42-2.26 1.4.58-.42 7-.42 7 .57 1.07 1 2.24 1 3.44C21 17.9 16.97 21 12 21s-9-3-9-7.56c0-1.25.5-2.4 1-3.44 0 0-1.89-6.42-.5-7 1.39-.58 4.72.23 6.5 2.23A9.04 9.04 0 0 1 12 5Z"/>
            </svg>
          </span>
          <div class="brand-text">
            <strong>DesktopPet AI</strong>
            <span>${escapeHtml(c.brandSub)}</span>
          </div>
        </div>

        <nav class="tabs-bar" aria-label="Menu pengaturan">
          <button type="button" class="tab-btn is-active" data-tab="gallery">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>
            <span>${escapeHtml(c.nav.gallery)}</span>
          </button>
          <button type="button" class="tab-btn" data-tab="ai">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>
            <span>${escapeHtml(c.nav.ai)}</span>
          </button>
          <button type="button" class="tab-btn" data-tab="tts">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
            <span>${escapeHtml(c.nav.tts)}</span>
          </button>
          <button type="button" class="tab-btn" data-tab="proactive">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>
            <span>${escapeHtml(c.nav.proactive)}</span>
          </button>
          <button type="button" class="tab-btn" data-tab="records">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
            <span>${escapeHtml(c.nav.records)}</span>
          </button>
        </nav>

        <div class="lang-row">
          <span>${escapeHtml(c.languageLabel)}</span>
          <div class="lang-switch" role="group" aria-label="${escapeHtml(c.languageLabel)}">
            <button type="button" class="lang-btn ${state.lang === "id" ? "is-active" : ""}" data-lang="id">ID</button>
            <button type="button" class="lang-btn ${state.lang === "en" ? "is-active" : ""}" data-lang="en">EN</button>
          </div>
        </div>

        <div class="sidebar-footer">
          <span>${escapeHtml(c.activePetLabel)}</span>
          <strong id="sidebar-active-pet">Kucing Mungil (Bawaan)</strong>
        </div>
      </aside>

      <main class="settings-main">
        <header class="page-header">
          <div>
            <h1 id="page-title">${escapeHtml(c.tabs.gallery.title)}</h1>
            <p id="page-subtitle">${escapeHtml(c.tabs.gallery.subtitle)}</p>
          </div>
          <div id="gallery-topbar-actions" class="topbar-actions">
            <button type="button" id="btn-open-create" class="btn btn-primary">${escapeHtml(c.gallery.newPet)}</button>
            <button type="button" id="btn-import-zip" class="btn">${escapeHtml(c.gallery.importZip)}</button>
          </div>
        </header>

        <div id="status-banner" class="status-banner info" hidden>
          <span id="status-text"></span>
          <button type="button" id="btn-close-status" class="btn btn-sm">${escapeHtml(c.close)}</button>
        </div>

      <div id="tab-gallery" class="tab-panel">
        <section id="create-panel" class="create-panel" hidden>
          <h2>${escapeHtml(c.gallery.createTitle)}</h2>
          <form id="create-pet-form">
            <div class="form-grid">
              <div class="field">
                <label for="create-name">${escapeHtml(c.gallery.petNameReq)}</label>
                <input id="create-name" class="input" type="text" maxlength="40" placeholder="${escapeHtml(c.gallery.petNamePlaceholder)}" required />
              </div>
              <div class="field">
                <label for="create-author">${escapeHtml(c.gallery.authorOpt)}</label>
                <input id="create-author" class="input" type="text" maxlength="40" placeholder="${escapeHtml(c.gallery.authorPlaceholder)}" />
              </div>
              <div class="field">
                <label>${escapeHtml(c.gallery.idleImgLabel)}</label>
                <div class="file-picker-row">
                  <button type="button" id="btn-pick-create-idle" class="btn">${escapeHtml(c.gallery.pickIdle)}</button>
                  <span id="create-idle-label" class="file-name-pill">${escapeHtml(c.gallery.noFilePicked)}</span>
                </div>
              </div>
            </div>
            <div class="create-footer">
              <label class="checkbox-label">
                <input id="create-activate" type="checkbox" checked />
                <span>${escapeHtml(c.gallery.activateNow)}</span>
              </label>
              <div class="topbar-actions">
                <button type="button" id="btn-cancel-create" class="btn">${escapeHtml(c.cancel)}</button>
                <button type="submit" class="btn btn-primary">${escapeHtml(c.gallery.saveCreate)}</button>
              </div>
            </div>
          </form>
        </section>

        <div class="workspace-grid">
          <section class="panel">
            <div class="panel-header">
              <h2>${escapeHtml(c.gallery.collectionTitle)}</h2>
            </div>
            <div id="gallery-list" class="gallery-list"></div>
          </section>

          <section class="panel">
            <div class="panel-header">
              <div>
                <h2 id="detail-title">${escapeHtml(c.gallery.previewBtn)}</h2>
                <p id="detail-subtitle" class="muted-note"></p>
              </div>
            </div>

            <div class="preview-box">
              <div id="preview-stage-host" class="preview-checker"></div>
              <div class="preview-controls">
                <div class="topbar-actions">
                  <button type="button" id="btn-toggle-facing" class="btn btn-sm">${escapeHtml(c.gallery.facingRight)}</button>
                </div>
                <div id="preview-pills" class="preview-pills"></div>
                <p id="preview-fallback-note" class="muted-note"></p>
              </div>
            </div>

            <form id="meta-edit-form" class="meta-edit-row" hidden>
              <div class="field">
                <label for="edit-pet-name">${escapeHtml(c.gallery.petNameReq)}</label>
                <input id="edit-pet-name" class="input" type="text" maxlength="40" required />
              </div>
              <div class="field">
                <label for="edit-pet-author">${escapeHtml(c.gallery.authorOpt)}</label>
                <input id="edit-pet-author" class="input" type="text" maxlength="40" />
              </div>
              <button type="submit" class="btn">${escapeHtml(c.gallery.saveInfo)}</button>
            </form>

            <div id="slots-section"></div>
          </section>
        </div>
      </div>

      <div id="tab-ai" class="tab-panel" hidden>
        <div class="ai-grid">
          <section class="panel">
            <div class="panel-header">
              <h2>${escapeHtml(c.ai.vaultTitle)}</h2>
              <span class="muted-note">${escapeHtml(c.ai.vaultNote)}</span>
            </div>

            <div class="key-card">
              <div class="key-header">
                <strong>${escapeHtml(c.ai.geminiKeyTitle)}</strong>
                <span id="gemini-key-badge" class="badge badge-optional">${escapeHtml(c.ai.notSet)}</span>
              </div>
              <div class="key-input-row">
                <input id="gemini-key-input" class="input" type="password" autocomplete="off" />
                <button type="button" id="btn-toggle-gemini-key" class="btn btn-sm">${escapeHtml(c.ai.show)}</button>
              </div>
              <div class="topbar-actions">
                <button type="button" id="btn-save-gemini-key" class="btn btn-sm btn-primary">${escapeHtml(c.ai.saveKey)}</button>
                <button type="button" id="btn-test-gemini" class="btn btn-sm">${escapeHtml(c.ai.testLoadModels)}</button>
                <button type="button" id="btn-delete-gemini-key" class="btn btn-sm btn-danger">${escapeHtml(c.delete)}</button>
              </div>
            </div>

            <div class="key-card">
              <div class="key-header">
                <strong>${escapeHtml(c.ai.elevenKeyTitle)}</strong>
                <span id="eleven-key-badge" class="badge badge-optional">${escapeHtml(c.ai.optionalEmpty)}</span>
              </div>
              <div class="key-input-row">
                <input id="eleven-key-input" class="input" type="password" autocomplete="off" />
                <button type="button" id="btn-toggle-eleven-key" class="btn btn-sm">${escapeHtml(c.ai.show)}</button>
              </div>
              <div class="topbar-actions">
                <button type="button" id="btn-save-eleven-key" class="btn btn-sm btn-primary">${escapeHtml(c.ai.saveKey)}</button>
                <button type="button" id="btn-delete-eleven-key" class="btn btn-sm btn-danger">${escapeHtml(c.delete)}</button>
              </div>
            </div>
          </section>

          <section class="panel">
            <div class="panel-header">
              <h2>${escapeHtml(c.ai.brainTitle)}</h2>
              <span id="ai-quota-note" class="muted-note"></span>
            </div>

            <form id="ai-settings-form" class="gallery-list">
              <div class="field">
                <label for="ai-model-id">${escapeHtml(c.ai.modelIdLabel)}</label>
                <input
                  id="ai-model-id"
                  class="input"
                  type="text"
                  maxlength="80"
                  placeholder="${escapeHtml(c.ai.modelIdPlaceholder)}"
                />
              </div>

              <div id="gemini-models-wrap" class="field" hidden>
                <label for="gemini-models-select">${escapeHtml(c.ai.pickActiveModel)}</label>
                <select id="gemini-models-select" class="model-list-select"></select>
              </div>

              <div class="field">
                <label for="ai-system-prompt">${escapeHtml(c.ai.promptLabel)}</label>
                <textarea id="ai-system-prompt" class="textarea" maxlength="600"></textarea>
              </div>

              <div class="inline-two-cols">
                <div class="field">
                  <label for="ai-history-window">${escapeHtml(c.ai.historyWindowLabel)}</label>
                  <input id="ai-history-window" class="input" type="number" min="2" max="20" />
                </div>
                <div class="field">
                  <label for="ai-rate-limit">${escapeHtml(c.ai.rateLimitLabel)}</label>
                  <input id="ai-rate-limit" class="input" type="number" min="5" max="120" />
                </div>
              </div>

              <div class="topbar-actions">
                <button type="submit" class="btn btn-primary">${escapeHtml(c.ai.saveAi)}</button>
                <button type="button" id="btn-reset-prompt" class="btn">${escapeHtml(c.ai.resetPrompt)}</button>
                <button type="button" id="btn-clear-chat-history" class="btn">${escapeHtml(c.ai.clearHistory)}</button>
              </div>
            </form>
          </section>
        </div>
      </div>

      <div id="tab-tts" class="tab-panel" hidden>
        <div class="ai-grid">
          <section class="panel">
            <div class="panel-header">
              <h2>${escapeHtml(c.tts.cardTitle)}</h2>
              <span id="tts-key-badge" class="badge badge-optional">${escapeHtml(c.tts.fallbackBadge)}</span>
            </div>

            <div class="key-card">
              <div class="key-header">
                <strong>${escapeHtml(c.tts.statusQuotaTitle)}</strong>
                <span id="tts-sub-note" class="muted-note">${escapeHtml(c.tts.notChecked)}</span>
              </div>
              <p class="muted-note">${escapeHtml(c.tts.shortSummary)}</p>
              <details class="info-disclosure">
                <summary>${escapeHtml(c.tts.detailsSummary)}</summary>
                <div class="info-disclosure-body">
                  <p class="muted-note">${escapeHtml(c.tts.detailsBody1)}</p>
                  <p class="muted-note">${escapeHtml(c.tts.detailsBody2)}</p>
                </div>
              </details>
              <div class="topbar-actions">
                <button type="button" id="btn-test-elevenlabs" class="btn btn-sm btn-primary">${escapeHtml(c.tts.testLoadVoices)}</button>
                <button type="button" id="btn-go-keychain" class="btn btn-sm">${escapeHtml(c.tts.goKeychain)}</button>
              </div>
            </div>

            <div class="key-card">
              <div class="key-header">
                <strong>${escapeHtml(c.tts.cacheTitle)}</strong>
                <span id="tts-cache-note" class="muted-note">0</span>
              </div>
              <p class="muted-note">${escapeHtml(c.tts.cacheDesc)}</p>
              <div class="topbar-actions">
                <button type="button" id="btn-clear-tts-cache" class="btn btn-sm btn-danger">${escapeHtml(c.tts.clearCache)}</button>
              </div>
            </div>
          </section>

          <section class="panel">
            <div class="panel-header">
              <h2>${escapeHtml(c.tts.settingsTitle)}</h2>
              <span class="muted-note">${escapeHtml(c.tts.singleQueueNote)}</span>
            </div>

            <form id="tts-settings-form" class="gallery-list">
              <label class="checkbox-label">
                <input id="tts-enabled" type="checkbox" checked />
                <span>${escapeHtml(c.tts.enableTts)}</span>
              </label>

              <label class="checkbox-label">
                <input id="tts-muted" type="checkbox" />
                <span>${escapeHtml(c.tts.muteTts)}</span>
              </label>

              <div class="field">
                <label for="tts-voice-id">${escapeHtml(c.tts.voiceIdLabel)}</label>
                <input
                  id="tts-voice-id"
                  class="input"
                  type="text"
                  maxlength="64"
                  placeholder="${escapeHtml(c.tts.voiceIdPlaceholder)}"
                />
              </div>

              <div id="eleven-voices-wrap" class="field" hidden>
                <label for="eleven-voices-select">${escapeHtml(c.tts.pickVoiceLabel)}</label>
                <select id="eleven-voices-select" class="model-list-select"></select>
              </div>

              <div class="field">
                <label for="tts-model-id">${escapeHtml(c.tts.modelIdLabel)}</label>
                <input
                  id="tts-model-id"
                  class="input"
                  type="text"
                  maxlength="64"
                  placeholder="${escapeHtml(c.tts.modelIdPlaceholder)}"
                />
              </div>

              <div id="eleven-models-wrap" class="field" hidden>
                <label for="eleven-models-select">${escapeHtml(c.tts.pickModelLabel)}</label>
                <select id="eleven-models-select" class="model-list-select"></select>
              </div>

              <label class="checkbox-label">
                <input id="tts-audio-tags" type="checkbox" />
                <span>${escapeHtml(c.tts.audioTagsLabel)}</span>
              </label>

              <div class="topbar-actions">
                <button type="submit" class="btn btn-primary">${escapeHtml(c.tts.saveTts)}</button>
                <button type="button" id="btn-test-speak" class="btn">${escapeHtml(c.tts.testSpeak)}</button>
              </div>
            </form>
          </section>
        </div>
      </div>

      <div id="tab-proactive" class="tab-panel" hidden>
        <div class="ai-grid">
          <section class="panel">
            <div class="panel-header">
              <h2>${escapeHtml(c.proactive.perceptionTitle)}</h2>
              <span class="badge badge-optional">${escapeHtml(c.proactive.defaultOff)}</span>
            </div>

            <form id="proactive-settings-form" class="gallery-list">
              <label class="checkbox-label">
                <input id="pro-screen-enabled" type="checkbox" />
                <span>${escapeHtml(c.proactive.screenToggle)}</span>
              </label>

              <label class="checkbox-label">
                <input id="pro-camera-enabled" type="checkbox" />
                <span>${escapeHtml(c.proactive.cameraToggle)}</span>
              </label>

              <details class="info-disclosure">
                <summary>${escapeHtml(c.proactive.privacySummary)}</summary>
                <div class="info-disclosure-body">
                  <p class="muted-note">${escapeHtml(c.proactive.privacyDetails)}</p>
                </div>
              </details>

              <div class="inline-two-cols">
                <div class="field">
                  <label for="pro-interval-min">${escapeHtml(c.proactive.intervalLabel)}</label>
                  <input id="pro-interval-min" class="input" type="number" min="5" max="180" value="45" />
                </div>
                <div class="field">
                  <label for="pro-cooldown-min">${escapeHtml(c.proactive.cooldownLabel)}</label>
                  <input id="pro-cooldown-min" class="input" type="number" min="5" max="120" value="15" />
                </div>
              </div>

              <div id="pro-interval-warning" class="warn-box" hidden>
                ${escapeHtml(c.proactive.intervalWarning)}
              </div>

              <hr style="border: none; border-top: 1px solid var(--border); margin: 4px 0;" />

              <label class="checkbox-label">
                <input id="focus-enabled" type="checkbox" />
                <span>${escapeHtml(c.proactive.focusToggle)}</span>
              </label>

              <div class="inline-two-cols">
                <div class="field">
                  <label for="focus-interval-min">${escapeHtml(c.proactive.focusEveryLabel)}</label>
                  <input id="focus-interval-min" class="input" type="number" min="5" max="240" value="45" />
                </div>
                <div class="field">
                  <label for="focus-message">${escapeHtml(c.proactive.focusMsgLabel)}</label>
                  <input id="focus-message" class="input" type="text" maxlength="180" />
                </div>
              </div>

              <div class="topbar-actions">
                <button type="submit" class="btn btn-primary">${escapeHtml(c.proactive.saveProactive)}</button>
                <button type="button" id="btn-trigger-proactive-now" class="btn">${escapeHtml(c.proactive.testNow)}</button>
              </div>
            </form>
          </section>

          <section class="panel">
            <div class="panel-header">
              <h2>${escapeHtml(c.proactive.alarmTitle)}</h2>
              <span id="pro-snooze-note" class="muted-note"></span>
            </div>

            <div class="key-card">
              <div class="key-header">
                <strong>${escapeHtml(c.proactive.snoozeQuickTitle)}</strong>
              </div>
              <p class="muted-note">${escapeHtml(c.proactive.snoozeQuickDesc)}</p>
              <div class="topbar-actions">
                <button type="button" id="btn-snooze-5m" class="btn btn-sm">${escapeHtml(c.proactive.snooze5m)}</button>
                <button type="button" id="btn-snooze-30m" class="btn btn-sm">${escapeHtml(c.proactive.snooze30m)}</button>
                <button type="button" id="btn-snooze-clear" class="btn btn-sm">${escapeHtml(c.proactive.snoozeClear)}</button>
              </div>
            </div>

            <div class="key-card">
              <div class="key-header">
                <strong>${escapeHtml(c.proactive.addAlarmTitle)}</strong>
              </div>
              <form id="add-daily-alarm-form" class="alarm-add-row">
                <div class="field">
                  <label for="daily-alarm-time">${escapeHtml(c.proactive.timeLabel)}</label>
                  <input id="daily-alarm-time" class="input" type="time" required />
                </div>
                <div class="field">
                  <label for="daily-alarm-label">${escapeHtml(c.proactive.labelLabel)}</label>
                  <input id="daily-alarm-label" class="input" type="text" maxlength="60" placeholder="${escapeHtml(c.proactive.labelPlaceholder)}" required />
                </div>
                <button type="submit" class="btn btn-primary">${escapeHtml(c.proactive.addBtn)}</button>
              </form>
            </div>

            <div id="daily-alarms-list" class="records-list"></div>
          </section>
        </div>
      </div>

      <div id="tab-records" class="tab-panel" hidden>
        <div class="ai-grid">
          <section class="panel">
            <div class="panel-header">
              <h2>${escapeHtml(c.records.tasksTitle)}</h2>
              <span class="muted-note">${escapeHtml(c.records.tasksNote)}</span>
            </div>
            <div id="tasks-list" class="records-list"></div>
          </section>

          <section class="panel">
            <div class="panel-header">
              <h2>${escapeHtml(c.records.notesTitle)}</h2>
              <span class="muted-note">${escapeHtml(c.records.notesNote)}</span>
            </div>
            <div id="notes-list" class="records-list"></div>
          </section>
        </div>
      </div>
      </main>
    </div>
  `;
}

async function toggleKeyVisibility(provider: "gemini" | "elevenlabs"): Promise<void> {
  const isGemini = provider === "gemini";
  const nextVisible = isGemini ? !state.geminiVisible : !state.elevenVisible;
  const input = document.getElementById(
    isGemini ? "gemini-key-input" : "eleven-key-input",
  ) as HTMLInputElement | null;

  if (nextVisible && input && !input.value.trim()) {
    try {
      const revealed = await invoke<string | null>("reveal_api_key", { provider });
      if (revealed) {
        input.value = revealed;
      }
    } catch (err) {
      setStatus("error", errorMessage(err));
      return;
    }
  }

  if (isGemini) {
    state.geminiVisible = nextVisible;
  } else {
    state.elevenVisible = nextVisible;
  }
  renderAiTab();
}

async function saveKeyFor(provider: "gemini" | "elevenlabs"): Promise<void> {
  if (state.busy) return;
  const input = document.getElementById(
    provider === "gemini" ? "gemini-key-input" : "eleven-key-input",
  ) as HTMLInputElement | null;
  const rawVal = input?.value.trim() ?? "";
  if (!rawVal) {
    setStatus("error", "Masukkan API key terlebih dahulu sebelum menyimpan.");
    return;
  }

  state.busy = true;
  try {
    const statuses = await invoke<ApiKeyStatuses>("save_api_key", {
      provider,
      value: rawVal,
    });
    if (state.aiPayload) {
      state.aiPayload.keyStatuses = statuses;
    }
    if (state.ttsPayload) {
      state.ttsPayload.hasElevenlabsKey = statuses.hasElevenlabsKey;
    }
    if (input) input.value = "";
    if (provider === "gemini") state.geminiVisible = false;
    if (provider === "elevenlabs") state.elevenVisible = false;
    renderAiTab();
    renderTtsTab();
    setStatus(
      "success",
      `API key ${provider === "gemini" ? "Gemini" : "ElevenLabs"} berhasil disimpan ke Keychain OS.`,
    );
  } catch (err) {
    setStatus("error", errorMessage(err));
  } finally {
    state.busy = false;
  }
}

async function deleteKeyFor(provider: "gemini" | "elevenlabs"): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  try {
    const statuses = await invoke<ApiKeyStatuses>("delete_api_key", { provider });
    if (state.aiPayload) {
      state.aiPayload.keyStatuses = statuses;
    }
    if (state.ttsPayload) {
      state.ttsPayload.hasElevenlabsKey = statuses.hasElevenlabsKey;
    }
    const input = document.getElementById(
      provider === "gemini" ? "gemini-key-input" : "eleven-key-input",
    ) as HTMLInputElement | null;
    if (input) input.value = "";
    renderAiTab();
    renderTtsTab();
    setStatus(
      "info",
      `API key ${provider === "gemini" ? "Gemini" : "ElevenLabs"} dihapus dari Keychain OS.`,
    );
  } catch (err) {
    setStatus("error", errorMessage(err));
  } finally {
    state.busy = false;
  }
}

async function handleTestGemini(): Promise<void> {
  if (state.busy) return;
  const input = document.getElementById("gemini-key-input") as HTMLInputElement | null;
  const typedKey = input?.value.trim() || null;

  state.busy = true;
  setStatus("info", "Menguji koneksi ke Google Gemini API dan memuat daftar model...");
  try {
    const res = await invoke<GeminiTestResult>("test_gemini_connection", {
      overrideKey: typedKey,
    });
    if (!res.ok) {
      state.geminiModels = [];
      renderAiTab();
      setStatus("error", res.message);
      return;
    }

    state.geminiModels = res.models;
    const modelInput = document.getElementById("ai-model-id") as HTMLInputElement | null;
    if (modelInput && !modelInput.value.trim() && res.models.length > 0) {
      const preferred =
        res.models.find((m) => m.id.includes("flash") && !m.id.includes("image")) ??
        res.models[0];
      modelInput.value = preferred.id;
      if (state.aiPayload) {
        state.aiPayload.settings.modelId = preferred.id;
      }
    }
    renderAiTab();
    setStatus("success", res.message);
  } catch (err) {
    setStatus("error", errorMessage(err));
  } finally {
    state.busy = false;
  }
}

async function handleTestElevenLabs(): Promise<void> {
  if (state.busy) return;
  const keyInput = document.getElementById("eleven-key-input") as HTMLInputElement | null;
  const typedKey = keyInput?.value.trim() || null;

  state.busy = true;
  setStatus("info", "Menghubungi ElevenLabs untuk memuat daftar suara, model, dan sisa kredit...");
  try {
    const res = await invoke<ElevenLabsTestResult>("test_elevenlabs_connection", {
      overrideKey: typedKey,
    });
    if (!res.ok) {
      state.elevenVoices = [];
      state.elevenModels = [];
      renderTtsTab();
      setStatus("error", res.message);
      return;
    }

    state.elevenVoices = res.voices;
    state.elevenModels = res.models;
    if (state.ttsPayload) {
      state.ttsPayload.lastSubscription = res.subscription;
      const modelInput = document.getElementById("tts-model-id") as HTMLInputElement | null;
      if (modelInput && !modelInput.value.trim() && res.models.length > 0) {
        const preferred =
          res.models.find((m) => m.modelId === "eleven_flash_v2_5") ??
          res.models.find((m) => m.modelId.includes("flash")) ??
          res.models[0];
        modelInput.value = preferred.modelId;
        state.ttsPayload.settings.modelId = preferred.modelId;
      }
      const voiceInput = document.getElementById("tts-voice-id") as HTMLInputElement | null;
      if (voiceInput && !voiceInput.value.trim() && res.voices.length > 0) {
        voiceInput.value = res.voices[0].voiceId;
        state.ttsPayload.settings.voiceId = res.voices[0].voiceId;
      }
    }
    renderTtsTab();
    setStatus("success", res.message);
  } catch (err) {
    setStatus("error", errorMessage(err));
  } finally {
    state.busy = false;
  }
}

function wireEvents(): void {
  document.getElementById("btn-close-status")?.addEventListener("click", clearStatus);

  document.querySelector(".tabs-bar")?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
    if (!btn) return;
    const tab = btn.dataset.tab as ActiveTab | undefined;
    if (tab) {
      state.activeTab = tab;
      renderTabs();
    }
  });

  document.querySelector(".lang-switch")?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-lang]");
    if (!btn) return;
    const nextLang = btn.dataset.lang as UiLang | undefined;
    if (nextLang && nextLang !== state.lang) {
      state.lang = nextLang;
      setSavedLang(nextLang);
      previewRenderer = null;
      buildShell();
      wireEvents();
      renderAll();
    }
  });

  document.getElementById("btn-open-create")?.addEventListener("click", () => {
    state.showCreatePanel = !state.showCreatePanel;
    renderCreatePanel();
  });

  document.getElementById("btn-cancel-create")?.addEventListener("click", () => {
    state.showCreatePanel = false;
    state.pendingCreateIdlePath = null;
    renderCreatePanel();
  });

  document
    .getElementById("btn-pick-create-idle")
    ?.addEventListener("click", () => void handlePickCreateIdle());

  document
    .getElementById("create-pet-form")
    ?.addEventListener("submit", (e) => void handleCreateSubmit(e));

  document
    .getElementById("btn-import-zip")
    ?.addEventListener("click", () => void handleImportZip());

  document.getElementById("btn-toggle-facing")?.addEventListener("click", () => {
    state.previewFacing = state.previewFacing === "right" ? "left" : "right";
    renderDetailPanel();
  });

  document.getElementById("preview-pills")?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-preview-state]");
    if (!btn) return;
    const next = btn.dataset.previewState as PetVisualState | undefined;
    if (next) {
      state.previewState = next;
      renderDetailPanel();
    }
  });

  document.getElementById("meta-edit-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (state.busy || !state.selectedDetail || state.selectedDetail.isBuiltin) return;
    const nameEl = document.getElementById("edit-pet-name") as HTMLInputElement | null;
    const authorEl = document.getElementById("edit-pet-author") as HTMLInputElement | null;
    const name = nameEl?.value.trim() ?? "";
    const author = authorEl?.value.trim() ?? "";
    if (!name) {
      setStatus("error", "Nama pet tidak boleh kosong.");
      return;
    }

    state.busy = true;
    void invoke<PetDetailPayload>("update_pet_meta", {
      petId: state.selectedDetail.id,
      name,
      author,
    })
      .then(async (updated) => {
        state.selectedDetail = updated;
        await refreshData(updated.id);
        setStatus("success", "Info karakter berhasil disimpan.");
      })
      .catch((err) => setStatus("error", errorMessage(err)))
      .finally(() => {
        state.busy = false;
      });
  });

  document.getElementById("gallery-list")?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id ?? "";

    if (action === "activate" && id) {
      state.confirmDeleteId = null;
      void invoke("select_active_pet", { petId: id })
        .then(async () => {
          await refreshData(id);
          setStatus("success", "Karakter aktif di layar berhasil diganti.");
        })
        .catch((err) => setStatus("error", errorMessage(err)));
    } else if (action === "inspect" && id) {
      state.confirmDeleteId = null;
      void refreshData(id);
    } else if (action === "export" && id) {
      state.confirmDeleteId = null;
      void handleExportZip(id);
    } else if (action === "ask-delete" && id) {
      state.confirmDeleteId = id;
      renderGallery();
    } else if (action === "cancel-delete") {
      state.confirmDeleteId = null;
      renderGallery();
    } else if (action === "confirm-delete" && id) {
      state.confirmDeleteId = null;
      void invoke<boolean>("delete_custom_pet", { petId: id })
        .then(async (wasActive) => {
          await refreshData(wasActive ? "builtin-cat" : undefined);
          setStatus(
            "info",
            wasActive
              ? "Pet dihapus. Karakter aktif dikembalikan ke Kucing Mungil (Bawaan)."
              : "Pet custom berhasil dihapus.",
          );
        })
        .catch((err) => setStatus("error", errorMessage(err)));
    }
  });

  document.getElementById("slots-section")?.addEventListener("click", (e) => {
    const uploadBtn = (e.target as HTMLElement).closest<HTMLElement>("[data-slot-upload]");
    if (uploadBtn) {
      const slot = uploadBtn.dataset.slotUpload as PetSlotName | undefined;
      if (slot) void handleUploadSlot(slot);
      return;
    }

    const clearBtn = (e.target as HTMLElement).closest<HTMLElement>("[data-slot-clear]");
    if (clearBtn) {
      const slot = clearBtn.dataset.slotClear as PetSlotName | undefined;
      if (slot) void handleClearSlot(slot);
    }
  });

  // === Tab Kunci API & AI ===
  document
    .getElementById("btn-toggle-gemini-key")
    ?.addEventListener("click", () => void toggleKeyVisibility("gemini"));
  document
    .getElementById("btn-toggle-eleven-key")
    ?.addEventListener("click", () => void toggleKeyVisibility("elevenlabs"));
  document
    .getElementById("btn-save-gemini-key")
    ?.addEventListener("click", () => void saveKeyFor("gemini"));
  document
    .getElementById("btn-save-eleven-key")
    ?.addEventListener("click", () => void saveKeyFor("elevenlabs"));
  document
    .getElementById("btn-delete-gemini-key")
    ?.addEventListener("click", () => void deleteKeyFor("gemini"));
  document
    .getElementById("btn-delete-eleven-key")
    ?.addEventListener("click", () => void deleteKeyFor("elevenlabs"));
  document
    .getElementById("btn-test-gemini")
    ?.addEventListener("click", () => void handleTestGemini());

  document
    .getElementById("gemini-models-select")
    ?.addEventListener("change", (e) => {
      const select = e.target as HTMLSelectElement;
      const modelInput = document.getElementById("ai-model-id") as HTMLInputElement | null;
      if (select.value && modelInput) {
        modelInput.value = select.value;
      }
    });

  document.getElementById("btn-reset-prompt")?.addEventListener("click", () => {
    const promptInput = document.getElementById("ai-system-prompt") as HTMLTextAreaElement | null;
    if (promptInput && state.aiPayload) {
      promptInput.value = state.aiPayload.defaultSystemPrompt;
    }
  });

  document.getElementById("btn-clear-chat-history")?.addEventListener("click", () => {
    void invoke("clear_chat_history")
      .then(() => setStatus("info", "Riwayat percakapan sementara sudah dibersihkan."))
      .catch((err) => setStatus("error", errorMessage(err)));
  });

  document.getElementById("ai-settings-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (state.busy) return;
    const modelInput = document.getElementById("ai-model-id") as HTMLInputElement | null;
    const promptInput = document.getElementById("ai-system-prompt") as HTMLTextAreaElement | null;
    const windowInput = document.getElementById("ai-history-window") as HTMLInputElement | null;
    const rateInput = document.getElementById("ai-rate-limit") as HTMLInputElement | null;

    const modelId = modelInput?.value.trim() ?? "";
    const systemPrompt = promptInput?.value.trim() ?? "";
    const historyWindow = Number(windowInput?.value ?? 8) || 8;
    const rateLimitPerHour = Number(rateInput?.value ?? 30) || 30;

    state.busy = true;
    void invoke<AiSettingsPayload>("save_ai_settings_cmd", {
      settings: {
        modelId,
        systemPrompt,
        historyWindow,
        rateLimitPerHour,
      },
    })
      .then((saved) => {
        state.aiPayload = saved;
        renderAiTab();
        setStatus("success", "Pengaturan AI berhasil disimpan.");
      })
      .catch((err) => setStatus("error", errorMessage(err)))
      .finally(() => {
        state.busy = false;
      });
  });

  // === Tab Suara (TTS) ===
  document
    .getElementById("btn-test-elevenlabs")
    ?.addEventListener("click", () => void handleTestElevenLabs());

  document.getElementById("btn-go-keychain")?.addEventListener("click", () => {
    state.activeTab = "ai";
    renderTabs();
  });

  document.getElementById("eleven-voices-select")?.addEventListener("change", (e) => {
    const select = e.target as HTMLSelectElement;
    const voiceInput = document.getElementById("tts-voice-id") as HTMLInputElement | null;
    if (select.value && voiceInput) {
      voiceInput.value = select.value;
    }
  });

  document.getElementById("eleven-models-select")?.addEventListener("change", (e) => {
    const select = e.target as HTMLSelectElement;
    const modelInput = document.getElementById("tts-model-id") as HTMLInputElement | null;
    if (select.value && modelInput) {
      modelInput.value = select.value;
    }
  });

  document.getElementById("tts-settings-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (state.busy) return;
    const enabledEl = document.getElementById("tts-enabled") as HTMLInputElement | null;
    const mutedEl = document.getElementById("tts-muted") as HTMLInputElement | null;
    const voiceEl = document.getElementById("tts-voice-id") as HTMLInputElement | null;
    const modelEl = document.getElementById("tts-model-id") as HTMLInputElement | null;
    const audioTagsEl = document.getElementById("tts-audio-tags") as HTMLInputElement | null;

    state.busy = true;
    void invoke<TtsSettingsPayload>("save_tts_settings_cmd", {
      settings: {
        enabled: Boolean(enabledEl?.checked ?? true),
        muted: Boolean(mutedEl?.checked ?? false),
        voiceId: voiceEl?.value.trim() ?? "",
        modelId: modelEl?.value.trim() ?? "",
        useAudioTags: Boolean(audioTagsEl?.checked ?? false),
      },
    })
      .then((saved) => {
        state.ttsPayload = saved;
        renderTtsTab();
        setStatus("success", "Pengaturan suara TTS berhasil disimpan.");
      })
      .catch((err) => setStatus("error", errorMessage(err)))
      .finally(() => {
        state.busy = false;
      });
  });

  document.getElementById("btn-test-speak")?.addEventListener("click", () => {
    void settingsTtsPlayer
      .speak(getCopy(state.lang).tts.testSpeakPhrase, "senang")
      .then((res) => {
        if (!res) return;
        if (res.mode === "elevenlabs") {
          setStatus("success", "Tes suara berhasil diputar lewat ElevenLabs API (MP3 disimpan ke cache).");
        } else if (res.mode === "elevenlabs_cache") {
          setStatus("success", "Tes suara diputar dari cache MP3 lokal (0 kredit).");
        } else if (res.mode === "fallback_webspeech") {
          setStatus("info", res.reason || "Tes suara diputar lewat Web Speech API bawaan sistem.");
        } else if (res.mode === "skipped") {
          setStatus("info", res.reason || "Suara sedang dibisukan atau dinonaktifkan.");
        }
        return invoke<TtsSettingsPayload>("get_tts_settings_payload").then((p) => {
          state.ttsPayload = p;
          renderTtsTab();
        });
      })
      .catch((err) => setStatus("error", errorMessage(err)));
  });

  document.getElementById("btn-clear-tts-cache")?.addEventListener("click", () => {
    void invoke<TtsCacheStats>("clear_tts_cache")
      .then((stats) => {
        if (state.ttsPayload) {
          state.ttsPayload.cacheStats = stats;
        }
        renderTtsTab();
        setStatus("info", "Cache MP3 lokal sudah dibersihkan.");
      })
      .catch((err) => setStatus("error", errorMessage(err)));
  });

  // === Tab Proaktif & Alarm ===
  document.getElementById("pro-interval-min")?.addEventListener("input", () => {
    const el = document.getElementById("pro-interval-min") as HTMLInputElement | null;
    const warn = document.getElementById("pro-interval-warning");
    if (el && warn) {
      warn.hidden = Number(el.value || 45) >= 30;
    }
  });

  const persistProactive = async (next: ProactiveSettings, successMsg: string) => {
    if (state.busy) return;
    state.busy = true;
    try {
      const saved = await invoke<ProactiveSettingsPayload>("save_proactive_settings_cmd", {
        settings: next,
      });
      state.proactivePayload = saved;
      renderProactiveTab();
      setStatus("success", successMsg);
    } catch (err) {
      setStatus("error", errorMessage(err));
    } finally {
      state.busy = false;
    }
  };

  document.getElementById("proactive-settings-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const cur = state.proactivePayload?.settings;
    const screenEl = document.getElementById("pro-screen-enabled") as HTMLInputElement | null;
    const cameraEl = document.getElementById("pro-camera-enabled") as HTMLInputElement | null;
    const intervalEl = document.getElementById("pro-interval-min") as HTMLInputElement | null;
    const cooldownEl = document.getElementById("pro-cooldown-min") as HTMLInputElement | null;
    const focusEnEl = document.getElementById("focus-enabled") as HTMLInputElement | null;
    const focusIntEl = document.getElementById("focus-interval-min") as HTMLInputElement | null;
    const focusMsgEl = document.getElementById("focus-message") as HTMLInputElement | null;

    const next: ProactiveSettings = {
      screenSnapshotEnabled: Boolean(screenEl?.checked ?? false),
      cameraSnapshotEnabled: Boolean(cameraEl?.checked ?? false),
      proactiveIntervalMinutes: Number(intervalEl?.value ?? 45) || 45,
      cooldownMinutes: Number(cooldownEl?.value ?? 15) || 15,
      focusReminderEnabled: Boolean(focusEnEl?.checked ?? false),
      focusIntervalMinutes: Number(focusIntEl?.value ?? 45) || 45,
      focusMessage: focusMsgEl?.value.trim() ?? "",
      dailyAlarms: cur?.dailyAlarms ?? [],
    };
    void persistProactive(next, "Pengaturan proaktif & pengingat fokus disimpan.");
  });

  document.getElementById("btn-trigger-proactive-now")?.addEventListener("click", () => {
    void invoke("trigger_proactive_check_now")
      .then(() =>
        setStatus(
          "info",
          "Cek proaktif dijalankan di jendela pet (perhatikan indikator snapshot; bila pet memilih [DIAM] tidak ada bubble).",
        ),
      )
      .catch((err) => setStatus("error", errorMessage(err)));
  });

  const applySnooze = (minutes: number) => {
    void invoke<ProactiveSettingsPayload>("set_proactive_snooze", { minutes })
      .then((p) => {
        state.proactivePayload = p;
        renderProactiveTab();
        setStatus(
          "info",
          minutes > 0
            ? `Mode Snooze aktif selama ${minutes} menit.`
            : "Mode Snooze dibatalkan.",
        );
      })
      .catch((err) => setStatus("error", errorMessage(err)));
  };

  document.getElementById("btn-snooze-5m")?.addEventListener("click", () => applySnooze(5));
  document.getElementById("btn-snooze-30m")?.addEventListener("click", () => applySnooze(30));
  document.getElementById("btn-snooze-clear")?.addEventListener("click", () => applySnooze(0));

  document.getElementById("add-daily-alarm-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!state.proactivePayload) return;
    const timeEl = document.getElementById("daily-alarm-time") as HTMLInputElement | null;
    const labelEl = document.getElementById("daily-alarm-label") as HTMLInputElement | null;
    const timeHhmm = timeEl?.value.trim() ?? "";
    const label = labelEl?.value.trim() ?? "";
    if (!timeHhmm || !label) {
      setStatus("error", "Jam dan label alarm wajib diisi.");
      return;
    }

    const cur = state.proactivePayload.settings;
    const next: ProactiveSettings = {
      ...cur,
      dailyAlarms: [
        ...cur.dailyAlarms,
        {
          id: `dalarm-${Date.now()}`,
          timeHhmm,
          label,
          enabled: true,
        },
      ],
    };
    if (labelEl) labelEl.value = "";
    void persistProactive(next, `Alarm harian ${timeHhmm} ditambahkan.`);
  });

  document.getElementById("daily-alarms-list")?.addEventListener("click", (e) => {
    if (!state.proactivePayload) return;
    const cur = state.proactivePayload.settings;

    const toggleBtn = (e.target as HTMLElement).closest<HTMLElement>("[data-toggle-daily-alarm]");
    if (toggleBtn) {
      const id = toggleBtn.dataset.toggleDailyAlarm;
      const next: ProactiveSettings = {
        ...cur,
        dailyAlarms: cur.dailyAlarms.map((a) =>
          a.id === id ? { ...a, enabled: !a.enabled } : a,
        ),
      };
      void persistProactive(next, "Status alarm harian diperbarui.");
      return;
    }

    const delBtn = (e.target as HTMLElement).closest<HTMLElement>("[data-delete-daily-alarm]");
    if (delBtn) {
      const id = delBtn.dataset.deleteDailyAlarm;
      const next: ProactiveSettings = {
        ...cur,
        dailyAlarms: cur.dailyAlarms.filter((a) => a.id !== id),
      };
      void persistProactive(next, "Alarm harian dihapus.");
    }
  });

  // === Tab Catatan & Pengingat ===
  document.getElementById("notes-list")?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-delete-note]");
    if (!btn) return;
    const noteId = btn.dataset.deleteNote;
    if (!noteId) return;
    void invoke<LocalNote[]>("delete_note", { noteId })
      .then((notes) => {
        state.notes = notes;
        renderRecordsTab();
      })
      .catch((err) => setStatus("error", errorMessage(err)));
  });

  document.getElementById("tasks-list")?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-cancel-task]");
    if (!btn) return;
    const taskId = btn.dataset.cancelTask;
    if (!taskId) return;
    void invoke<LocalTaskItem[]>("cancel_task", { taskId })
      .then((tasks) => {
        state.tasks = tasks;
        renderRecordsTab();
      })
      .catch((err) => setStatus("error", errorMessage(err)));
  });
}

function populateStaticPreviewFallback(): void {
  state.pets = [
    {
      id: "builtin-cat",
      name: "Kucing Mungil (Bawaan)",
      author: "DesktopPet AI",
      isBuiltin: true,
      isActive: true,
      filledSlots: ["idle", "walking", "happy", "dragged", "sleep"],
      slotCount: 5,
      idleDataUrl: null,
      updatedAt: 0,
    },
  ];
  state.selectedId = "builtin-cat";
  state.selectedDetail = {
    id: "builtin-cat",
    name: "Kucing Mungil (Bawaan)",
    author: "DesktopPet AI",
    isBuiltin: true,
    isActive: true,
    slots: {},
  };
  renderAll();
}

async function bootstrapSettings(): Promise<void> {
  buildShell();
  wireEvents();

  const hasTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  if (!hasTauri) {
    populateStaticPreviewFallback();
    return;
  }

  try {
    await refreshData();
  } catch (err) {
    setStatus("error", errorMessage(err));
  }

  await listen<ActivePetPayload>("pet://character-changed", (event) => {
    void refreshData(event.payload.id);
  });
  await listen<LocalNote[]>("pet://notes-updated", (event) => {
    state.notes = event.payload;
    renderRecordsTab();
  });
  await listen<LocalTaskItem[]>("pet://tasks-updated", (event) => {
    state.tasks = event.payload;
    renderRecordsTab();
  });
  await listen<TtsSettings>("pet://tts-settings-changed", (event) => {
    if (state.ttsPayload) {
      state.ttsPayload.settings = event.payload;
      renderTtsTab();
    }
  });
}

void bootstrapSettings();
