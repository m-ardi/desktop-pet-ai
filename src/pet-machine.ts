import { invoke } from "@tauri-apps/api/core";
import type { PetStageRenderer } from "./pet-renderer";
import type {
  ActivePetPayload,
  PetDirection,
  PetVisualState,
  SafeBounds,
} from "./types";

type AutoPhase = "idle" | "walk_left" | "walk_right" | "sit" | "sleep";

const SLEEP_AFTER_MS = 28_000;
const HAPPY_DURATION_MS = 1_500;
const HOP_INTERVAL_MIN_MS = 9_000;
const HOP_INTERVAL_MAX_MS = 18_000;
const MAX_PARTICLES = 6;

export class PetStateMachine {
  private renderer: PetStageRenderer;

  private bounds: SafeBounds;
  private locked = false;
  private visible = true;
  private chatOpen = false;
  private isDragging = false;
  private isFalling = false;

  private posX: number;
  private posY: number;

  private autoPhase: AutoPhase = "idle";
  private phaseEndsAt = 0;
  private happyUntil = 0;
  private aiOverrideState: PetVisualState | null = null;
  private aiOverrideUntil = 0;
  private lastInteractionAt = performance.now();
  private lastParticleAt = 0;
  private nextHopAt = 0;
  private hopTimerId: number | null = null;
  private landingTimerId: number | null = null;

  private lastFrameTime = performance.now();
  private lastPositionSyncAt = 0;
  private positionUpdateInFlight = false;
  private pendingSyncX: number | null = null;
  private pendingSyncY: number | null = null;

  private fallVelocityY = 0;
  private rafId: number | null = null;

  constructor(
    renderer: PetStageRenderer,
    initialBounds: SafeBounds,
    initialLocked: boolean,
    initialVisible: boolean,
  ) {
    this.renderer = renderer;
    this.bounds = initialBounds;
    this.locked = initialLocked;
    this.visible = initialVisible;
    this.posX = initialBounds.currentX;
    this.posY = initialBounds.currentY;

    const now = performance.now();
    this.scheduleNextPhase("idle", now);
    this.scheduleNextHop(now);
    this.renderVisualState();
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    const loop = (now: number) => {
      this.tick(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public getPosition(): { x: number; y: number } {
    return { x: this.posX, y: this.posY };
  }

  public setActivePet(payload: ActivePetPayload): void {
    this.renderer.setPet(payload);
    this.lastInteractionAt = performance.now();
    if (this.autoPhase === "sleep") {
      this.scheduleNextPhase("idle", this.lastInteractionAt);
    }
    this.renderVisualState();
  }

  public setLocked(locked: boolean): void {
    this.locked = locked;
    if (locked && (this.autoPhase === "walk_left" || this.autoPhase === "walk_right")) {
      this.scheduleNextPhase("idle", performance.now());
    }
    this.renderVisualState();
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) {
      this.lastInteractionAt = performance.now();
      if (this.autoPhase === "sleep") {
        this.scheduleNextPhase("idle", this.lastInteractionAt);
      }
    }
    this.renderVisualState();
  }

  public setChatOpen(open: boolean): void {
    this.chatOpen = open;
    const now = performance.now();
    this.lastInteractionAt = now;
    if (open && (this.autoPhase === "walk_left" || this.autoPhase === "walk_right" || this.autoPhase === "sleep")) {
      this.scheduleNextPhase("sit", now);
    }
    this.renderVisualState();
  }

  public setAiStateOverride(state: PetVisualState | null, durationMs = 4200): void {
    const now = performance.now();
    this.lastInteractionAt = now;
    if (!state || state === "idle") {
      this.aiOverrideState = null;
      this.aiOverrideUntil = 0;
    } else {
      this.aiOverrideState = state;
      this.aiOverrideUntil = now + durationMs;
      if (state === "happy") {
        this.spawnHeartOrStar();
      }
    }
    this.renderVisualState();
  }

  public syncExternalBounds(bounds: SafeBounds): void {
    this.bounds = bounds;
    this.posX = bounds.currentX;
    this.posY = bounds.currentY;
  }

  public applyResetBounds(bounds: SafeBounds): void {
    this.bounds = bounds;
    this.posX = bounds.currentX;
    this.posY = bounds.currentY;
    this.isDragging = false;
    this.isFalling = false;
    this.fallVelocityY = 0;
    this.happyUntil = 0;
    this.aiOverrideState = null;
    this.aiOverrideUntil = 0;
    this.lastInteractionAt = performance.now();
    this.scheduleNextPhase("idle", this.lastInteractionAt);
    this.triggerLandingSquash();
    this.renderVisualState();
  }

  public updateBounds(bounds: SafeBounds): void {
    this.bounds = bounds;
    this.clampCurrentPositionToBounds();
  }

  public triggerHappy(spawnBurst = true): void {
    const now = performance.now();
    this.lastInteractionAt = now;
    this.aiOverrideState = null;
    this.aiOverrideUntil = 0;
    if (this.autoPhase === "sleep") {
      this.scheduleNextPhase("idle", now);
    }
    this.happyUntil = now + HAPPY_DURATION_MS;

    if (spawnBurst && now - this.lastParticleAt >= 170) {
      this.lastParticleAt = now;
      this.spawnHeartOrStar();
    }
    this.renderVisualState();
  }

  public beginDrag(): void {
    const now = performance.now();
    this.lastInteractionAt = now;
    this.isDragging = true;
    this.isFalling = false;
    this.fallVelocityY = 0;
    this.happyUntil = 0;
    this.aiOverrideState = null;
    this.aiOverrideUntil = 0;
    if (this.autoPhase === "sleep") {
      this.scheduleNextPhase("idle", now);
    }
    this.renderVisualState();
  }

  public moveDraggedTo(targetX: number, targetY: number): void {
    if (!this.isDragging) return;
    this.posX = targetX;
    this.posY = targetY;
    this.pushWindowPosition(Math.round(targetX), Math.round(targetY), true);
  }

  public async endDrag(): Promise<void> {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.lastInteractionAt = performance.now();

    try {
      const freshBounds = await invoke<SafeBounds>("get_safe_bounds");
      this.bounds = freshBounds;
      this.posX = freshBounds.currentX;
      this.posY = freshBounds.currentY;
    } catch {
      // Gunakan bounds terakhir jika IPC gagal sesaat
    }

    if (this.posY < this.bounds.floorY - 1) {
      this.isFalling = true;
      this.fallVelocityY = 120 * this.bounds.scaleFactor;
    } else {
      this.posY = this.bounds.floorY;
      this.pushWindowPosition(Math.round(this.posX), Math.round(this.posY), true);
      this.triggerLandingSquash();
    }

    this.scheduleNextPhase("idle", performance.now());
    this.renderVisualState();
  }

  private tick(now: number): void {
    const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = now;

    if (!this.visible) {
      return;
    }

    // 1. Gravitasi jatuh saat dilepas di udara
    if (this.isFalling) {
      const gravity = 2400 * this.bounds.scaleFactor;
      this.fallVelocityY += gravity * dt;
      this.posY += this.fallVelocityY * dt;

      if (this.posY >= this.bounds.floorY) {
        this.posY = this.bounds.floorY;
        this.isFalling = false;
        this.fallVelocityY = 0;
        this.pushWindowPosition(Math.round(this.posX), Math.round(this.posY), true);
        this.triggerLandingSquash();
      } else {
        this.pushWindowPosition(Math.round(this.posX), Math.round(this.posY), false);
      }
      this.renderVisualState();
      return;
    }

    if (this.isDragging) {
      return;
    }

    // 2. Pastikan posisi selalu di dalam batas aman layar
    if (this.clampCurrentPositionToBounds()) {
      this.pushWindowPosition(Math.round(this.posX), Math.round(this.posY), true);
    }

    if (this.aiOverrideState && now >= this.aiOverrideUntil) {
      this.aiOverrideState = null;
      this.aiOverrideUntil = 0;
    }

    const hasAiOverride = this.aiOverrideState !== null;

    // 3. Cek transisi tidur jika lama tidak ada interaksi
    const isHappy = now < this.happyUntil;
    if (
      !isHappy &&
      !hasAiOverride &&
      !this.chatOpen &&
      this.autoPhase !== "sleep" &&
      now - this.lastInteractionAt >= SLEEP_AFTER_MS
    ) {
      this.autoPhase = "sleep";
      this.phaseEndsAt = now + this.randomRange(16_000, 26_000);
      this.renderVisualState();
      return;
    }

    // 4. Lompat kecil sesekali saat tidak dikunci / tidak tidur / tidak happy / tidak chat
    if (
      !isHappy &&
      !hasAiOverride &&
      !this.locked &&
      !this.chatOpen &&
      this.autoPhase !== "sleep" &&
      now >= this.nextHopAt
    ) {
      this.triggerMiniHop();
      this.scheduleNextHop(now);
    }

    // 5. Ganti fase acak saat waktunya habis
    if (now >= this.phaseEndsAt) {
      this.advanceAutoPhase(now);
    }

    // 6. Gerak horizontal bila sedang jalan & tidak dikunci & tidak happy & tidak sedang chat
    if (
      !this.locked &&
      !this.chatOpen &&
      !isHappy &&
      !hasAiOverride &&
      (this.autoPhase === "walk_left" || this.autoPhase === "walk_right")
    ) {
      const speedPx = 68 * this.bounds.scaleFactor;
      const dir = this.autoPhase === "walk_left" ? -1 : 1;
      this.posX += dir * speedPx * dt;

      if (this.posX <= this.bounds.minX) {
        this.posX = this.bounds.minX;
        this.autoPhase = "walk_right";
        this.phaseEndsAt = now + this.randomRange(2_400, 4_600);
      } else if (this.posX >= this.bounds.maxX) {
        this.posX = this.bounds.maxX;
        this.autoPhase = "walk_left";
        this.phaseEndsAt = now + this.randomRange(2_400, 4_600);
      }

      if (now - this.lastPositionSyncAt >= 28) {
        this.lastPositionSyncAt = now;
        this.pushWindowPosition(Math.round(this.posX), Math.round(this.posY), false);
      }
    }

    this.renderVisualState();
  }

  private advanceAutoPhase(now: number): void {
    if (this.locked || this.chatOpen) {
      const nextLockedPhase: AutoPhase = Math.random() < 0.55 ? "idle" : "sit";
      this.scheduleNextPhase(nextLockedPhase, now);
      return;
    }

    if (this.autoPhase === "sleep") {
      this.lastInteractionAt = now;
      this.scheduleNextPhase("idle", now);
      return;
    }

    const roll = Math.random();
    if (roll < 0.28) {
      this.scheduleNextPhase("idle", now);
    } else if (roll < 0.54) {
      this.scheduleNextPhase("walk_left", now);
    } else if (roll < 0.8) {
      this.scheduleNextPhase("walk_right", now);
    } else {
      this.scheduleNextPhase("sit", now);
    }
  }

  private scheduleNextPhase(phase: AutoPhase, now: number): void {
    this.autoPhase = phase;
    switch (phase) {
      case "idle":
        this.phaseEndsAt = now + this.randomRange(2_200, 4_800);
        break;
      case "walk_left":
      case "walk_right":
        this.phaseEndsAt = now + this.randomRange(2_400, 5_200);
        break;
      case "sit":
        this.phaseEndsAt = now + this.randomRange(3_500, 6_800);
        break;
      case "sleep":
        this.phaseEndsAt = now + this.randomRange(16_000, 26_000);
        break;
    }
  }

  private scheduleNextHop(now: number): void {
    this.nextHopAt = now + this.randomRange(HOP_INTERVAL_MIN_MS, HOP_INTERVAL_MAX_MS);
  }

  private triggerMiniHop(): void {
    const stageEl = this.renderer.stageEl;
    stageEl.classList.remove("is-jumping");
    void stageEl.offsetWidth;
    stageEl.classList.add("is-jumping");
    if (this.hopTimerId !== null) {
      window.clearTimeout(this.hopTimerId);
    }
    this.hopTimerId = window.setTimeout(() => {
      stageEl.classList.remove("is-jumping");
      this.hopTimerId = null;
    }, 540);
  }

  private triggerLandingSquash(): void {
    const stageEl = this.renderer.stageEl;
    stageEl.classList.remove("is-landing");
    void stageEl.offsetWidth;
    stageEl.classList.add("is-landing");
    if (this.landingTimerId !== null) {
      window.clearTimeout(this.landingTimerId);
    }
    this.landingTimerId = window.setTimeout(() => {
      stageEl.classList.remove("is-landing");
      this.landingTimerId = null;
    }, 260);
  }

  private spawnHeartOrStar(): void {
    const effectsEl = this.renderer.effectsEl;
    while (effectsEl.childElementCount >= MAX_PARTICLES) {
      effectsEl.firstElementChild?.remove();
    }

    const isHeart = Math.random() < 0.65;
    const particle = document.createElement("span");
    particle.className = `pet-particle ${isHeart ? "heart" : "star"}`;
    particle.textContent = isHeart ? "♥" : "✦";

    const offsetX = 78 + this.randomRange(-26, 26);
    const offsetY = 26 + this.randomRange(-6, 8);
    particle.style.left = `${offsetX}px`;
    particle.style.top = `${offsetY}px`;

    effectsEl.appendChild(particle);
    window.setTimeout(() => {
      particle.remove();
    }, 980);
  }

  private renderVisualState(): void {
    const now = performance.now();
    let visual: PetVisualState = "idle";
    let facing: PetDirection = this.renderer.getFacing();

    if (this.isDragging) {
      visual = "dragged";
    } else if (now < this.happyUntil) {
      visual = "happy";
    } else if (this.aiOverrideState && now < this.aiOverrideUntil) {
      visual = this.aiOverrideState;
    } else if (this.autoPhase === "walk_left" && !this.locked && !this.chatOpen) {
      visual = "walk";
      facing = "left";
    } else if (this.autoPhase === "walk_right" && !this.locked && !this.chatOpen) {
      visual = "walk";
      facing = "right";
    } else if (this.autoPhase === "sit") {
      visual = "sit";
    } else if (this.autoPhase === "sleep") {
      visual = "sleep";
    } else {
      visual = "idle";
    }

    this.renderer.setState(visual, facing);
  }

  private clampCurrentPositionToBounds(): boolean {
    const clampedX = Math.max(this.bounds.minX, Math.min(this.bounds.maxX, this.posX));
    const clampedY = Math.max(this.bounds.minY, Math.min(this.bounds.maxY, this.posY));
    const changed = clampedX !== this.posX || clampedY !== this.posY;
    this.posX = clampedX;
    this.posY = clampedY;
    return changed;
  }

  private pushWindowPosition(x: number, y: number, force: boolean): void {
    if (this.positionUpdateInFlight && !force) {
      this.pendingSyncX = x;
      this.pendingSyncY = y;
      return;
    }

    this.positionUpdateInFlight = true;
    invoke<SafeBounds>("set_pet_position", { x, y })
      .then((updatedBounds) => {
        this.bounds = updatedBounds;
      })
      .catch(() => {
        // Abaikan error IPC sementara agar animasi lokal tetap aman
      })
      .finally(() => {
        this.positionUpdateInFlight = false;
        if (this.pendingSyncX !== null && this.pendingSyncY !== null) {
          const nextX = this.pendingSyncX;
          const nextY = this.pendingSyncY;
          this.pendingSyncX = null;
          this.pendingSyncY = null;
          this.pushWindowPosition(nextX, nextY, false);
        }
      });
  }

  private randomRange(min: number, max: number): number {
    return min + Math.random() * (max - min);
  }
}
