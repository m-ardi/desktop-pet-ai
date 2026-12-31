import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCopy, getSavedLang } from "./i18n";
import { attachPetInteractions } from "./pet-interaction";
import { PetStateMachine } from "./pet-machine";
import { PetStageRenderer } from "./pet-renderer";
import { TtsAudioPlayer } from "./tts-player";
import { VoiceRecorder, type RecordedVoiceClip } from "./voice-input";
import "./styles.css";
import type {
  ActivePetPayload,
  ChatReplyPayload,
  InitialPetState,
  PetVisualState,
  ProactiveAlarmEvent,
  ProactiveAnalysisResult,
  ProactiveCaptureRequestEvent,
  SafeBounds,
  ToolNotificationPayload,
  TtsSettings,
} from "./types";

/**
 * Mengambil tepat 1 frame JPEG terkompresi kecil dari webcam di memori, lalu langsung menutup track kamera.
 * Tidak ada video streaming dan tidak pernah menyimpan foto ke disk.
 */
async function captureCameraSingleJpegBase64(): Promise<string | null> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return null;
  }

  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 360 } },
      audio: false,
    });

    const video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("timeout")), 3500);
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("video error"));
      };
      void video.play().catch(reject);
    });

    const srcW = video.videoWidth || 640;
    const srcH = video.videoHeight || 360;
    const targetW = Math.min(srcW, 640);
    const targetH = Math.max(1, Math.round((srcH / srcW) * targetW));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.65);
    const commaIdx = dataUrl.indexOf(",");
    return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : null;
  } catch {
    // Izin kamera ditolak OS atau kamera tidak tersedia -> nonaktif aman tanpa crash
    return null;
  } finally {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
    }
  }
}

async function bootstrap(): Promise<void> {
  const root = document.getElementById("app");
  if (!root) {
    throw new Error("Elemen #app tidak ditemukan");
  }

  root.innerHTML = `
    <div class="pet-window-layout">
      <div id="pet-capture-indicator" class="pet-capture-indicator" hidden></div>
      <div id="pet-chat-dock" class="pet-chat-dock" hidden>
        <div id="pet-bubble" class="pet-bubble" hidden>
          <button type="button" id="pet-bubble-close" class="pet-bubble-close" aria-label="Tutup pesan">×</button>
          <div id="pet-bubble-text"></div>
          <div id="pet-bubble-tools" class="pet-bubble-tools" hidden></div>
          <div id="pet-bubble-actions" class="pet-bubble-actions" hidden>
            <button type="button" id="btn-alarm-snooze" class="pet-bubble-action-btn">Snooze 5m</button>
            <button type="button" id="btn-alarm-done" class="pet-bubble-action-btn primary">Selesai</button>
          </div>
        </div>
        <form id="pet-chat-form" class="pet-chat-form" hidden>
          <button
            type="button"
            id="pet-mic-btn"
            class="pet-mic-btn"
            title="Bicara langsung (klik untuk mulai/kirim)"
            aria-label="Bicara langsung lewat mikrofon"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10v2a7 7 0 0 0 14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="22" />
            </svg>
          </button>
          <input
            id="pet-chat-input"
            class="pet-chat-input"
            type="text"
            maxlength="400"
            placeholder="Ketik atau klik mic..."
            autocomplete="off"
          />
          <button type="submit" id="pet-chat-send" class="pet-chat-btn">Kirim</button>
          <button type="button" id="pet-chat-close" class="pet-chat-dismiss" aria-label="Tutup chat">×</button>
        </form>
      </div>
      <div id="pet-stage-container"></div>
    </div>
  `;

  const stageContainer = document.getElementById("pet-stage-container");
  const captureIndicator = document.getElementById("pet-capture-indicator");
  const chatDock = document.getElementById("pet-chat-dock");
  const bubbleEl = document.getElementById("pet-bubble");
  const bubbleTextEl = document.getElementById("pet-bubble-text");
  const bubbleToolsEl = document.getElementById("pet-bubble-tools");
  const bubbleActionsEl = document.getElementById("pet-bubble-actions");
  const alarmSnoozeBtn = document.getElementById("btn-alarm-snooze");
  const alarmDoneBtn = document.getElementById("btn-alarm-done");
  const bubbleCloseBtn = document.getElementById("pet-bubble-close");
  const chatForm = document.getElementById("pet-chat-form") as HTMLFormElement | null;
  const micBtn = document.getElementById("pet-mic-btn") as HTMLButtonElement | null;
  const chatInput = document.getElementById("pet-chat-input") as HTMLInputElement | null;
  const chatSendBtn = document.getElementById("pet-chat-send") as HTMLButtonElement | null;
  const chatCloseBtn = document.getElementById("pet-chat-close");

  if (
    !stageContainer ||
    !captureIndicator ||
    !chatDock ||
    !bubbleEl ||
    !bubbleTextEl ||
    !bubbleToolsEl ||
    !bubbleActionsEl ||
    !alarmSnoozeBtn ||
    !alarmDoneBtn ||
    !bubbleCloseBtn ||
    !chatForm ||
    !micBtn ||
    !chatInput ||
    !chatSendBtn ||
    !chatCloseBtn
  ) {
    throw new Error("Elemen antarmuka pet gagal diinisialisasi");
  }

  const applyUiLang = () => {
    const pw = getCopy(getSavedLang()).petWindow;
    chatInput.placeholder = pw.inputPlaceholder;
    chatSendBtn.textContent = pw.send;
    micBtn.title = pw.micTitle;
    alarmSnoozeBtn.textContent = pw.snooze5m;
    alarmDoneBtn.textContent = pw.done;
  };
  applyUiLang();
  window.addEventListener("storage", (e) => {
    if (e.key === "desktop_pet_ui_lang") {
      applyUiLang();
    }
  });

  const initial = await invoke<InitialPetState>("get_initial_state");
  const renderer = new PetStageRenderer(stageContainer, initial.activePet);

  const machine = new PetStateMachine(
    renderer,
    initial.bounds,
    initial.locked,
    initial.visible,
  );

  attachPetInteractions(renderer.hitboxEl, machine);
  machine.start();

  const ttsPlayer = new TtsAudioPlayer({
    onSpeakingChange: (speaking) => {
      if (speaking) {
        machine.setAiStateOverride("talking", 25_000);
      } else {
        machine.setAiStateOverride(null);
      }
    },
  });

  const voiceRecorder = new VoiceRecorder();

  let inputOpen = false;
  let bubbleVisible = false;
  let sending = false;
  let proactiveBusy = false;
  let bubbleHideTimer: number | null = null;
  let activeAlarmContext: { label: string; message: string } | null = null;

  const clearBubbleTimer = () => {
    if (bubbleHideTimer !== null) {
      window.clearTimeout(bubbleHideTimer);
      bubbleHideTimer = null;
    }
  };

  const syncPanelWindow = async () => {
    const needExpanded = inputOpen || bubbleVisible;
    chatDock.hidden = !needExpanded;
    bubbleEl.hidden = !bubbleVisible;
    chatForm.hidden = !inputOpen;
    machine.setChatOpen(inputOpen);
    try {
      const nextBounds = await invoke<SafeBounds>("set_pet_chat_panel_mode", {
        expanded: needExpanded,
      });
      machine.syncExternalBounds(nextBounds);
    } catch {
      // Abaikan jika ukuran jendela tidak berubah
    }
  };

  const showBubble = async (
    text: string,
    opts?: {
      isError?: boolean;
      toolLabel?: string;
      autoHideMs?: number;
      alarmContext?: { label: string; message: string } | null;
    },
  ) => {
    clearBubbleTimer();
    bubbleVisible = true;
    bubbleEl.classList.toggle("is-error", Boolean(opts?.isError));
    bubbleTextEl.textContent = text;

    if (opts?.toolLabel) {
      bubbleToolsEl.textContent = opts.toolLabel;
      bubbleToolsEl.hidden = false;
    } else {
      bubbleToolsEl.hidden = true;
      bubbleToolsEl.textContent = "";
    }

    activeAlarmContext = opts?.alarmContext ?? null;
    bubbleActionsEl.hidden = !activeAlarmContext;

    await syncPanelWindow();

    if (opts?.autoHideMs && opts.autoHideMs > 0) {
      bubbleHideTimer = window.setTimeout(() => {
        bubbleVisible = false;
        activeAlarmContext = null;
        bubbleActionsEl.hidden = true;
        void syncPanelWindow();
      }, opts.autoHideMs);
    }
  };

  const toggleChatInput = async (forceOpen?: boolean) => {
    inputOpen = forceOpen !== undefined ? forceOpen : !inputOpen;
    await syncPanelWindow();
    if (inputOpen) {
      window.setTimeout(() => chatInput.focus(), 40);
    }
  };

  bubbleCloseBtn.addEventListener("click", () => {
    clearBubbleTimer();
    bubbleVisible = false;
    activeAlarmContext = null;
    bubbleActionsEl.hidden = true;
    void syncPanelWindow();
  });

  alarmDoneBtn.addEventListener("click", () => {
    clearBubbleTimer();
    ttsPlayer.stop();
    bubbleVisible = false;
    activeAlarmContext = null;
    bubbleActionsEl.hidden = true;
    machine.setAiStateOverride("happy", 1_600);
    void syncPanelWindow();
  });

  alarmSnoozeBtn.addEventListener("click", () => {
    const ctx = activeAlarmContext;
    clearBubbleTimer();
    ttsPlayer.stop();
    activeAlarmContext = null;
    bubbleActionsEl.hidden = true;
    if (ctx) {
      void invoke("snooze_alarm_5m", {
        label: ctx.label,
        message: ctx.message,
      }).catch(() => {});
    }
    void showBubble(getCopy(getSavedLang()).petWindow.snoozedMsg, {
      autoHideMs: 3_000,
    });
  });

  chatCloseBtn.addEventListener("click", () => {
    if (voiceRecorder.isRecording()) {
      voiceRecorder.cancel();
      micBtn.classList.remove("is-recording");
    }
    clearBubbleTimer();
    inputOpen = false;
    bubbleVisible = false;
    activeAlarmContext = null;
    bubbleActionsEl.hidden = true;
    void syncPanelWindow();
  });

  const submitVoiceClip = async (clip: RecordedVoiceClip | null) => {
    micBtn.classList.remove("is-recording");
    const pw = getCopy(getSavedLang()).petWindow;
    if (!clip) {
      await showBubble(pw.voiceTooShort, {
        isError: true,
        autoHideMs: 4_000,
      });
      return;
    }

    sending = true;
    micBtn.disabled = true;
    chatInput.disabled = true;
    chatSendBtn.disabled = true;
    machine.setAiStateOverride("thinking", 25_000);
    await showBubble(pw.listeningAndThinking, { isError: false });

    try {
      const reply = await invoke<ChatReplyPayload>("send_pet_voice_chat", {
        audioBase64: clip.audioBase64,
        mimeType: clip.mimeType,
      });
      const toolLabel =
        reply.toolActions.length > 0
          ? `${pw.localActionPrefix}: ${reply.toolActions.join(", ")}`
          : undefined;

      machine.setAiStateOverride(reply.petState || "talking", 4_800);
      await showBubble(reply.replyText, {
        isError: false,
        toolLabel,
        autoHideMs: 11_000,
      });
      void ttsPlayer.speak(reply.replyText, reply.emotionTag);
    } catch (err) {
      const msg =
        typeof err === "string"
          ? err
          : err instanceof Error
            ? err.message
            : "Gagal memproses suara lewat Gemini.";
      machine.setAiStateOverride("surprised", 2_500);
      await showBubble(msg, { isError: true, autoHideMs: 9_000 });
    } finally {
      sending = false;
      micBtn.disabled = false;
      chatInput.disabled = false;
      chatSendBtn.disabled = false;
    }
  };

  const toggleVoiceRecording = async () => {
    if (sending) return;

    if (voiceRecorder.isRecording()) {
      const clip = await voiceRecorder.stop();
      await submitVoiceClip(clip);
      return;
    }

    ttsPlayer.stop();
    inputOpen = true;
    await syncPanelWindow();

    try {
      await voiceRecorder.start({
        onTick: (secs) => {
          const mm = String(Math.floor(secs / 60));
          const ss = String(secs % 60).padStart(2, "0");
          void showBubble(getCopy(getSavedLang()).petWindow.listeningTick(mm, ss));
        },
        onAutoFinish: (clip) => {
          void submitVoiceClip(clip);
        },
      });
      micBtn.classList.add("is-recording");
      machine.setAiStateOverride("thinking", 26_000);
    } catch (err) {
      micBtn.classList.remove("is-recording");
      const msg =
        err instanceof Error
          ? err.message
          : "Mikrofon tidak bisa diakses.";
      await showBubble(msg, { isError: true, autoHideMs: 6_000 });
    }
  };

  micBtn.addEventListener("click", () => {
    void toggleVoiceRecording();
  });

  renderer.hitboxEl.addEventListener("dblclick", () => {
    void toggleChatInput();
  });

  chatForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (sending) return;
    const message = chatInput.value.trim();
    if (!message) return;

    sending = true;
    chatInput.disabled = true;
    chatSendBtn.disabled = true;
    chatInput.value = "";

    const pw = getCopy(getSavedLang()).petWindow;
    machine.setAiStateOverride("thinking", 25_000);
    await showBubble(pw.thinking, { isError: false });

    try {
      const reply = await invoke<ChatReplyPayload>("send_pet_chat", { message });
      const toolLabel =
        reply.toolActions.length > 0
          ? `${pw.localActionPrefix}: ${reply.toolActions.join(", ")}`
          : undefined;

      machine.setAiStateOverride(reply.petState || "talking", 4_800);
      await showBubble(reply.replyText, {
        isError: false,
        toolLabel,
        autoHideMs: 11_000,
      });
      void ttsPlayer.speak(reply.replyText, reply.emotionTag);
    } catch (err) {
      const msg =
        typeof err === "string"
          ? err
          : err instanceof Error
            ? err.message
            : "Gagal ngobrol dengan Gemini saat ini.";
      machine.setAiStateOverride("surprised", 2_500);
      await showBubble(msg, { isError: true, autoHideMs: 9_000 });
    } finally {
      sending = false;
      chatInput.disabled = false;
      chatSendBtn.disabled = false;
      if (inputOpen) {
        chatInput.focus();
      }
    }
  });

  await listen<boolean>("pet://lock-changed", (event) => {
    machine.setLocked(Boolean(event.payload));
  });

  await listen<boolean>("pet://visibility-changed", (event) => {
    const visible = Boolean(event.payload);
    machine.setVisible(visible);
    if (!visible) {
      clearBubbleTimer();
      inputOpen = false;
      bubbleVisible = false;
      activeAlarmContext = null;
      bubbleActionsEl.hidden = true;
      void syncPanelWindow();
    }
  });

  await listen<SafeBounds>("pet://reset-position", (event) => {
    clearBubbleTimer();
    inputOpen = false;
    bubbleVisible = false;
    activeAlarmContext = null;
    bubbleActionsEl.hidden = true;
    machine.setChatOpen(false);
    chatDock.hidden = true;
    bubbleEl.hidden = true;
    chatForm.hidden = true;
    void invoke<SafeBounds>("set_pet_chat_panel_mode", { expanded: false })
      .then((b) => machine.applyResetBounds(b))
      .catch(() => machine.applyResetBounds(event.payload));
  });

  await listen<ActivePetPayload>("pet://character-changed", (event) => {
    machine.setActivePet(event.payload);
  });

  await listen("pet://toggle-chat", () => {
    void toggleChatInput();
  });

  await listen("pet://start-voice", () => {
    void toggleVoiceRecording();
  });

  await listen<string>("pet://ai-state-override", (event) => {
    machine.setAiStateOverride(event.payload as PetVisualState, 4_500);
  });

  await listen<ToolNotificationPayload>("pet://tool-notification", (event) => {
    machine.setAiStateOverride("reminder", 8_000);
    void showBubble(event.payload.message, {
      toolLabel: `Pengingat (${event.payload.kind})`,
      alarmContext: {
        label: event.payload.label,
        message: event.payload.message,
      },
    });
    void ttsPlayer.speak(event.payload.message, "pengingat");
  });

  await listen<ProactiveAlarmEvent>("pet://proactive-alarm", (event) => {
    machine.setAiStateOverride("reminder", 12_000);
    void showBubble(event.payload.message, {
      toolLabel: event.payload.label,
      alarmContext: {
        label: event.payload.label,
        message: event.payload.message,
      },
    });
    void ttsPlayer.speak(event.payload.message, "pengingat");
  });

  await listen<ProactiveCaptureRequestEvent>(
    "pet://proactive-capture-request",
    async (event) => {
      if (proactiveBusy || sending) return;
      proactiveBusy = true;

      const label =
        event.payload.screenEnabled && event.payload.cameraEnabled
          ? "📸🖥️ Snapshot..."
          : event.payload.cameraEnabled
            ? "📸 Kamera..."
            : "🖥️ Layar...";
      captureIndicator.textContent = label;
      captureIndicator.hidden = false;

      let cameraBase64: string | null = null;
      try {
        if (event.payload.cameraEnabled) {
          cameraBase64 = await captureCameraSingleJpegBase64();
        }
        const res = await invoke<ProactiveAnalysisResult>("run_proactive_analysis", {
          cameraJpegBase64: cameraBase64,
          manualTrigger: event.payload.manualTrigger,
        });
        // Hapus referensi string kamera segera dari memori JS
        cameraBase64 = null;

        if (!res.silent && res.replyText) {
          machine.setAiStateOverride(res.petState || "talking", 5_500);
          await showBubble(res.replyText, {
            toolLabel: getCopy(getSavedLang()).petWindow.proactiveLabel,
            autoHideMs: 11_000,
          });
          void ttsPlayer.speak(res.replyText, res.emotionTag ?? undefined);
        } else if (event.payload.manualTrigger && res.skippedReason) {
          await showBubble(res.skippedReason, {
            autoHideMs: 5_000,
          });
        }
      } catch (err) {
        cameraBase64 = null;
        if (event.payload.manualTrigger) {
          const msg =
            typeof err === "string"
              ? err
              : err instanceof Error
                ? err.message
                : "Gagal menjalankan cek proaktif.";
          await showBubble(msg, { isError: true, autoHideMs: 6_000 });
        }
      } finally {
        captureIndicator.hidden = true;
        proactiveBusy = false;
      }
    },
  );

  await listen<TtsSettings>("pet://tts-settings-changed", (event) => {
    if (event.payload.muted || !event.payload.enabled) {
      ttsPlayer.stop();
    }
  });

  // Sinkronkan ulang batas aman saat layar/DPI berubah atau aplikasi kembali fokus
  window.addEventListener("resize", () => {
    void invoke<SafeBounds>("get_safe_bounds")
      .then((bounds) => machine.updateBounds(bounds))
      .catch(() => {});
  });
}

void bootstrap();
