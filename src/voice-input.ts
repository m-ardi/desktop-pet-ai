export interface RecordedVoiceClip {
  audioBase64: string;
  mimeType: string;
  durationMs: number;
}

const MAX_RECORD_MS = 25_000;

function pickSupportedAudioMime(): string {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/ogg",
    "audio/mp4",
  ];
  if (typeof MediaRecorder === "undefined") {
    return "audio/webm";
  }
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      if (comma >= 0) {
        resolve(result.slice(comma + 1));
      } else {
        reject(new Error("Gagal mengonversi rekaman audio."));
      }
    };
    reader.onerror = () => reject(new Error("Gagal membaca rekaman audio."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Perekam mikrofon ringan di memori (tanpa menyimpan file ke disk).
 * Langsung mematikan track mikrofon setelah berhenti/batal agar indikator mic OS mati.
 */
export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private mimeType = "audio/webm";
  private startedAt = 0;
  private autoStopTimer: number | null = null;
  private tickInterval: number | null = null;
  private onAutoFinish: ((clip: RecordedVoiceClip | null) => void) | null = null;
  private resolveStop: ((clip: RecordedVoiceClip | null) => void) | null = null;
  private cancelled = false;

  public isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === "recording";
  }

  public async start(opts?: {
    onTick?: (elapsedSeconds: number) => void;
    onAutoFinish?: (clip: RecordedVoiceClip | null) => void;
  }): Promise<void> {
    if (this.isRecording()) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Mikrofon tidak tersedia di perangkat ini.");
    }
    if (typeof MediaRecorder === "undefined") {
      throw new Error("Perekaman audio tidak didukung di WebView ini.");
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
    } catch {
      throw new Error("Izin mikrofon ditolak atau mikrofon tidak terdeteksi.");
    }

    this.stream = stream;
    this.chunks = [];
    this.cancelled = false;
    this.onAutoFinish = opts?.onAutoFinish ?? null;
    this.resolveStop = null;

    const preferredMime = pickSupportedAudioMime();
    const recorder = preferredMime
      ? new MediaRecorder(stream, { mimeType: preferredMime })
      : new MediaRecorder(stream);

    this.mimeType = recorder.mimeType || preferredMime || "audio/webm";
    this.recorder = recorder;
    this.startedAt = performance.now();

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    recorder.onstop = async () => {
      const durationMs = Math.round(performance.now() - this.startedAt);
      const wasCancelled = this.cancelled;
      const chunks = this.chunks;
      const mime = this.mimeType;
      const manualResolve = this.resolveStop;
      const autoCb = this.onAutoFinish;

      this.cleanup();

      let clip: RecordedVoiceClip | null = null;
      if (!wasCancelled && chunks.length > 0 && durationMs >= 300) {
        try {
          const blob = new Blob(chunks, { type: mime });
          if (blob.size > 200) {
            const audioBase64 = await blobToBase64(blob);
            clip = { audioBase64, mimeType: mime, durationMs };
          }
        } catch {
          clip = null;
        }
      }

      if (manualResolve) {
        manualResolve(clip);
      } else if (autoCb) {
        autoCb(clip);
      }
    };

    recorder.start(250);

    if (opts?.onTick) {
      opts.onTick(0);
      this.tickInterval = window.setInterval(() => {
        const secs = Math.floor((performance.now() - this.startedAt) / 1000);
        opts.onTick?.(secs);
      }, 300);
    }

    this.autoStopTimer = window.setTimeout(() => {
      if (this.isRecording()) {
        this.recorder?.stop();
      }
    }, MAX_RECORD_MS);
  }

  public stop(): Promise<RecordedVoiceClip | null> {
    if (!this.isRecording() || !this.recorder) {
      this.cleanup();
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      this.resolveStop = resolve;
      this.recorder?.stop();
    });
  }

  public cancel(): void {
    this.cancelled = true;
    if (this.recorder && this.recorder.state !== "inactive") {
      try {
        this.recorder.stop();
      } catch {
        this.cleanup();
      }
    } else {
      this.cleanup();
    }
  }

  private cleanup(): void {
    if (this.autoStopTimer !== null) {
      window.clearTimeout(this.autoStopTimer);
      this.autoStopTimer = null;
    }
    if (this.tickInterval !== null) {
      window.clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.recorder = null;
    this.chunks = [];
    this.resolveStop = null;
    this.onAutoFinish = null;
  }
}
