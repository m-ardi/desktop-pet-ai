import { invoke } from "@tauri-apps/api/core";
import type { SynthesizeSpeechResult } from "./types";

export interface TtsPlaybackHooks {
  onSpeakingChange?: (speaking: boolean) => void;
  onStatusInfo?: (info: string) => void;
}

/**
 * Antrean tunggal pemutar suara pet:
 * - Memastikan hanya 1 request/suara aktif dalam satu waktu.
 * - Memutar MP3 dari ElevenLabs (atau cache lokal) jika tersedia.
 * - Fallback otomatis ke Web Speech API bawaan OS/browser bila key kosong, error, offline, atau kredit habis.
 */
export class TtsAudioPlayer {
  private hooks: TtsPlaybackHooks;
  private activeSeq = 0;
  private currentAudio: HTMLAudioElement | null = null;
  private currentObjectUrl: string | null = null;

  constructor(hooks: TtsPlaybackHooks = {}) {
    this.hooks = hooks;
  }

  public stop(): void {
    this.activeSeq += 1;
    this.cleanupAudioOnly();
    this.hooks.onSpeakingChange?.(false);
  }

  public async speak(text: string, emotionTag?: string): Promise<SynthesizeSpeechResult | null> {
    const seq = ++this.activeSeq;
    this.cleanupAudioOnly();

    const trimmed = text.trim();
    if (!trimmed) {
      this.hooks.onSpeakingChange?.(false);
      return null;
    }

    try {
      const res = await invoke<SynthesizeSpeechResult>("synthesize_pet_speech", {
        text: trimmed,
        emotionTag: emotionTag ?? null,
      });

      if (seq !== this.activeSeq) {
        return null;
      }

      if (res.mode === "skipped" || res.mode === "cancelled") {
        this.hooks.onSpeakingChange?.(false);
        return res;
      }

      if (
        (res.mode === "elevenlabs" || res.mode === "elevenlabs_cache") &&
        res.audioBase64
      ) {
        const played = await this.playBase64Audio(
          seq,
          res.audioBase64,
          res.mimeType || "audio/mpeg",
        );
        if (!played && seq === this.activeSeq) {
          this.speakWithWebSpeech(seq, res.cleanText);
        }
        return res;
      }

      if (res.mode === "fallback_webspeech") {
        if (res.reason) {
          this.hooks.onStatusInfo?.(res.reason);
        }
        this.speakWithWebSpeech(seq, res.cleanText);
        return res;
      }

      return res;
    } catch {
      if (seq === this.activeSeq) {
        this.speakWithWebSpeech(seq, trimmed);
      }
      return null;
    }
  }

  private cleanupAudioOnly(): void {
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.onended = null;
      this.currentAudio.onerror = null;
      this.currentAudio.src = "";
      this.currentAudio = null;
    }
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Abaikan jika WebView belum siap
      }
    }
  }

  private async playBase64Audio(
    seq: number,
    base64: string,
    mimeType: string,
  ): Promise<boolean> {
    try {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mimeType });
      const url = URL.createObjectURL(blob);

      if (seq !== this.activeSeq) {
        URL.revokeObjectURL(url);
        return true;
      }

      const audio = new Audio(url);
      this.currentAudio = audio;
      this.currentObjectUrl = url;
      this.hooks.onSpeakingChange?.(true);

      return await new Promise<boolean>((resolve) => {
        audio.onended = () => {
          if (seq === this.activeSeq) {
            this.cleanupAudioOnly();
            this.hooks.onSpeakingChange?.(false);
          }
          resolve(true);
        };
        audio.onerror = () => {
          if (seq === this.activeSeq) {
            this.cleanupAudioOnly();
            this.hooks.onSpeakingChange?.(false);
          }
          resolve(false);
        };
        void audio.play().catch(() => {
          if (seq === this.activeSeq) {
            this.cleanupAudioOnly();
            this.hooks.onSpeakingChange?.(false);
          }
          resolve(false);
        });
      });
    } catch {
      return false;
    }
  }

  private speakWithWebSpeech(seq: number, cleanText: string): void {
    if (!("speechSynthesis" in window) || !cleanText.trim()) {
      this.hooks.onSpeakingChange?.(false);
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleanText);
      const voices = window.speechSynthesis.getVoices();
      const idVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith("id")) ??
        voices.find((v) => v.lang.toLowerCase().startsWith("en")) ??
        null;
      if (idVoice) {
        utterance.voice = idVoice;
        utterance.lang = idVoice.lang;
      } else {
        utterance.lang = "id-ID";
      }
      utterance.rate = 1.03;
      utterance.pitch = 1.08;

      utterance.onstart = () => {
        if (seq === this.activeSeq) {
          this.hooks.onSpeakingChange?.(true);
        }
      };
      utterance.onend = () => {
        if (seq === this.activeSeq) {
          this.hooks.onSpeakingChange?.(false);
        }
      };
      utterance.onerror = () => {
        if (seq === this.activeSeq) {
          this.hooks.onSpeakingChange?.(false);
        }
      };

      this.hooks.onSpeakingChange?.(true);
      window.speechSynthesis.speak(utterance);
    } catch {
      this.hooks.onSpeakingChange?.(false);
    }
  }
}
