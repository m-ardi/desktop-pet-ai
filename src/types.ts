export type PetVisualState =
  | "idle"
  | "walk"
  | "sit"
  | "sleep"
  | "happy"
  | "dragged"
  | "talking"
  | "thinking"
  | "surprised"
  | "reminder";

export type PetSlotName =
  | "idle"
  | "walking"
  | "talking"
  | "thinking"
  | "happy"
  | "surprised"
  | "dragged"
  | "sleep"
  | "reminder";

export interface PetSlotMeta {
  key: PetSlotName;
  label: string;
  required: boolean;
  visualState: PetVisualState;
  badgeIcon: string;
  badgeLabel: string;
  hint: string;
}

export const PET_SLOT_LIST: PetSlotMeta[] = [
  {
    key: "idle",
    label: "Idle (Diam)",
    required: true,
    visualState: "idle",
    badgeIcon: "•",
    badgeLabel: "Diam",
    hint: "Gambar utama yang wajib ada untuk menjadi dasar semua fallback.",
  },
  {
    key: "walking",
    label: "Walking (Jalan)",
    required: false,
    visualState: "walk",
    badgeIcon: "🐾",
    badgeLabel: "Jalan",
    hint: "Saat berjalan kiri/kanan di layar.",
  },
  {
    key: "talking",
    label: "Talking (Bicara)",
    required: false,
    visualState: "talking",
    badgeIcon: "💬",
    badgeLabel: "Bicara",
    hint: "Saat berbicara atau menampilkan bubble chat.",
  },
  {
    key: "thinking",
    label: "Thinking (Berpikir)",
    required: false,
    visualState: "thinking",
    badgeIcon: "💭",
    badgeLabel: "Berpikir",
    hint: "Saat menunggu respons AI.",
  },
  {
    key: "happy",
    label: "Happy (Senang)",
    required: false,
    visualState: "happy",
    badgeIcon: "♥",
    badgeLabel: "Senang",
    hint: "Saat diklik, dielus, atau sedang senang.",
  },
  {
    key: "surprised",
    label: "Surprised (Kaget)",
    required: false,
    visualState: "surprised",
    badgeIcon: "!",
    badgeLabel: "Kaget",
    hint: "Saat kaget atau bereaksi cepat.",
  },
  {
    key: "dragged",
    label: "Dragged (Diseret)",
    required: false,
    visualState: "dragged",
    badgeIcon: "✋",
    badgeLabel: "Diseret",
    hint: "Saat ditahan dan diseret oleh kursor.",
  },
  {
    key: "sleep",
    label: "Sleep (Tidur)",
    required: false,
    visualState: "sleep",
    badgeIcon: "💤",
    badgeLabel: "Tidur",
    hint: "Saat mengantuk atau tertidur karena lama diam.",
  },
  {
    key: "reminder",
    label: "Reminder (Pengingat)",
    required: false,
    visualState: "reminder",
    badgeIcon: "🔔",
    badgeLabel: "Pengingat",
    hint: "Saat alarm atau pengingat lokal berbunyi.",
  },
];

export type PetDirection = "left" | "right";

export interface SafeBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  floorY: number;
  windowWidth: number;
  windowHeight: number;
  scaleFactor: number;
  currentX: number;
  currentY: number;
}

export interface ActivePetPayload {
  id: string;
  name: string;
  isBuiltin: boolean;
  slots: Partial<Record<PetSlotName, string>>;
}

export interface PetSummary {
  id: string;
  name: string;
  author: string;
  isBuiltin: boolean;
  isActive: boolean;
  filledSlots: PetSlotName[];
  slotCount: number;
  idleDataUrl: string | null;
  updatedAt: number;
}

export interface PetDetailPayload {
  id: string;
  name: string;
  author: string;
  isBuiltin: boolean;
  isActive: boolean;
  slots: Partial<Record<PetSlotName, string>>;
}

export interface InitialPetState {
  locked: boolean;
  visible: boolean;
  bounds: SafeBounds;
  activePet: ActivePetPayload;
}

export interface CursorAndWindowPos {
  cursorX: number;
  cursorY: number;
  windowX: number;
  windowY: number;
}

// === Slice 3 Types ===

export interface ApiKeyStatuses {
  hasGeminiKey: boolean;
  hasElevenlabsKey: boolean;
}

export interface AiSettings {
  modelId: string;
  systemPrompt: string;
  historyWindow: number;
  rateLimitPerHour: number;
}

export interface AiSettingsPayload {
  settings: AiSettings;
  keyStatuses: ApiKeyStatuses;
  remainingQuota: number;
  defaultSystemPrompt: string;
}

export interface GeminiModelInfo {
  id: string;
  displayName: string;
  description: string;
}

export interface GeminiTestResult {
  ok: boolean;
  message: string;
  models: GeminiModelInfo[];
}

export interface ChatReplyPayload {
  replyText: string;
  emotionTag: string;
  petState: PetVisualState;
  toolActions: string[];
  remainingQuota: number;
}

export interface LocalNote {
  id: string;
  content: string;
  createdAt: number;
}

export interface LocalTaskItem {
  id: string;
  kind: "timer" | "alarm";
  label: string;
  triggerAtEpochMs: number;
  displayTime: string;
}

export interface ToolNotificationPayload {
  id: string;
  kind: string;
  label: string;
  message: string;
}

// === Slice 4 Types (ElevenLabs TTS & Fallback) ===

export interface TtsSettings {
  enabled: boolean;
  muted: boolean;
  voiceId: string;
  modelId: string;
  useAudioTags: boolean;
}

export interface ElevenLabsVoiceInfo {
  voiceId: string;
  name: string;
  category: string;
}

export interface ElevenLabsModelInfo {
  modelId: string;
  name: string;
  description: string;
  canDoTextToSpeech: boolean;
}

export interface ElevenLabsSubscriptionInfo {
  tier: string;
  characterCount: number;
  characterLimit: number;
  remainingCharacters: number;
}

export interface ElevenLabsTestResult {
  ok: boolean;
  message: string;
  subscription: ElevenLabsSubscriptionInfo | null;
  voices: ElevenLabsVoiceInfo[];
  models: ElevenLabsModelInfo[];
}

export interface TtsCacheStats {
  fileCount: number;
  totalBytes: number;
}

export interface TtsSettingsPayload {
  settings: TtsSettings;
  hasElevenlabsKey: boolean;
  cacheStats: TtsCacheStats;
  lastSubscription: ElevenLabsSubscriptionInfo | null;
}

export interface SynthesizeSpeechResult {
  mode: "skipped" | "elevenlabs" | "elevenlabs_cache" | "fallback_webspeech" | "cancelled";
  cleanText: string;
  audioBase64: string | null;
  mimeType: string | null;
  reason: string | null;
}

// === Slice 5 Types (Alarm Proaktif & Persepsi Layar/Kamera) ===

export interface DailyAlarmItem {
  id: string;
  timeHhmm: string;
  label: string;
  enabled: boolean;
}

export interface ProactiveSettings {
  screenSnapshotEnabled: boolean;
  cameraSnapshotEnabled: boolean;
  proactiveIntervalMinutes: number;
  cooldownMinutes: number;
  focusReminderEnabled: boolean;
  focusIntervalMinutes: number;
  focusMessage: string;
  dailyAlarms: DailyAlarmItem[];
}

export interface ProactiveSettingsPayload {
  settings: ProactiveSettings;
  snoozeUntilEpochMs: number;
  lastCommentEpochMs: number;
  isSnoozed: boolean;
}

export interface ProactiveAlarmEvent {
  id: string;
  kind: string;
  label: string;
  message: string;
}

export interface ProactiveCaptureRequestEvent {
  screenEnabled: boolean;
  cameraEnabled: boolean;
  manualTrigger: boolean;
}

export interface ProactiveAnalysisResult {
  silent: boolean;
  replyText: string | null;
  emotionTag: string | null;
  petState: PetVisualState | null;
  skippedReason: string | null;
  usedScreen: boolean;
  usedCamera: boolean;
}
