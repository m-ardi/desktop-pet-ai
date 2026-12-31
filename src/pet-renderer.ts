import { renderCatMascotMarkup } from "./pet-svg";
import {
  PET_SLOT_LIST,
  type ActivePetPayload,
  type PetDirection,
  type PetSlotName,
  type PetVisualState,
} from "./types";

const STATE_TO_SLOT: Record<PetVisualState, PetSlotName> = {
  idle: "idle",
  sit: "idle",
  walk: "walking",
  talking: "talking",
  thinking: "thinking",
  happy: "happy",
  surprised: "surprised",
  dragged: "dragged",
  sleep: "sleep",
  reminder: "reminder",
};

const SLOT_META_MAP = new Map(PET_SLOT_LIST.map((item) => [item.key, item]));

/**
 * Mengelola tampilan maskot (baik preset SVG bawaan maupun PNGTuber custom dengan fallback CSS + badge ikon).
 * Dipakai bersama oleh jendela utama `pet` dan pratinjau langsung di jendela `settings`.
 */
export class PetStageRenderer {
  public readonly stageEl: HTMLElement;
  public readonly effectsEl: HTMLElement;
  public readonly hitboxEl: HTMLElement;

  private readonly svgHostEl: HTMLElement;
  private readonly customWrapEl: HTMLElement;
  private readonly customImgEl: HTMLImageElement;
  private readonly badgeEl: HTMLElement;
  private readonly badgeIconEl: HTMLElement;

  private pet: ActivePetPayload;
  private visualState: PetVisualState = "idle";
  private facing: PetDirection = "right";
  private currentImgSrc = "";

  constructor(container: HTMLElement, initialPet: ActivePetPayload) {
    container.innerHTML = `
      <div class="pet-stage" data-mode="builtin" data-state="idle" data-facing="right" data-fallback="false">
        <div class="pet-effects" aria-hidden="true"></div>
        <div class="pet-zzz" aria-hidden="true">
          <span class="zzz-char z1">z</span>
          <span class="zzz-char z2">z</span>
          <span class="zzz-char z3">Z</span>
        </div>
        <div class="pet-fallback-badge" aria-hidden="true" hidden>
          <span class="pet-fallback-badge-icon"></span>
        </div>
        <div class="pet-hitbox" role="img" aria-label="Karakter DesktopPet AI">
          <div class="pet-svg-host">${renderCatMascotMarkup()}</div>
          <div class="pet-custom-wrap" hidden>
            <img class="pet-custom-img" alt="Karakter Pet" draggable="false" />
          </div>
        </div>
      </div>
    `;

    const stage = container.querySelector<HTMLElement>(".pet-stage");
    const effects = container.querySelector<HTMLElement>(".pet-effects");
    const hitbox = container.querySelector<HTMLElement>(".pet-hitbox");
    const svgHost = container.querySelector<HTMLElement>(".pet-svg-host");
    const customWrap = container.querySelector<HTMLElement>(".pet-custom-wrap");
    const customImg = container.querySelector<HTMLImageElement>(".pet-custom-img");
    const badge = container.querySelector<HTMLElement>(".pet-fallback-badge");
    const badgeIcon = container.querySelector<HTMLElement>(".pet-fallback-badge-icon");

    if (
      !stage ||
      !effects ||
      !hitbox ||
      !svgHost ||
      !customWrap ||
      !customImg ||
      !badge ||
      !badgeIcon
    ) {
      throw new Error("Elemen renderer pet gagal diinisialisasi.");
    }

    this.stageEl = stage;
    this.effectsEl = effects;
    this.hitboxEl = hitbox;
    this.svgHostEl = svgHost;
    this.customWrapEl = customWrap;
    this.customImgEl = customImg;
    this.badgeEl = badge;
    this.badgeIconEl = badgeIcon;
    this.pet = initialPet;

    this.syncDisplay();
  }

  public setPet(pet: ActivePetPayload): void {
    this.pet = pet;
    this.hitboxEl.setAttribute("aria-label", pet.name || "Karakter DesktopPet AI");
    this.syncDisplay();
  }

  public setState(state: PetVisualState, facing: PetDirection): void {
    if (this.visualState === state && this.facing === facing) {
      return;
    }
    this.visualState = state;
    this.facing = facing;
    this.syncDisplay();
  }

  public getFacing(): PetDirection {
    return this.facing;
  }

  public getIsUsingFallback(): boolean {
    return this.stageEl.dataset.fallback === "true";
  }

  private syncDisplay(): void {
    this.stageEl.dataset.state = this.visualState;
    this.stageEl.dataset.facing = this.facing;

    const useBuiltin = this.pet.isBuiltin || !this.pet.slots.idle;
    if (useBuiltin) {
      this.stageEl.dataset.mode = "builtin";
      this.stageEl.dataset.fallback = "false";
      this.svgHostEl.hidden = false;
      this.customWrapEl.hidden = true;
      this.badgeEl.hidden = true;
      return;
    }

    this.stageEl.dataset.mode = "custom";
    this.svgHostEl.hidden = true;
    this.customWrapEl.hidden = false;

    const targetSlot = STATE_TO_SLOT[this.visualState];
    const slotSrc = this.pet.slots[targetSlot];
    const idleSrc = this.pet.slots.idle ?? "";

    // Slot `sit` memakai fallback halus tanpa badge mengganggu jika tidak ada slot khusus
    const isFallback =
      !slotSrc && targetSlot !== "idle" && this.visualState !== "sit";
    const resolvedSrc = slotSrc || idleSrc;

    if (resolvedSrc && this.currentImgSrc !== resolvedSrc) {
      this.currentImgSrc = resolvedSrc;
      this.customImgEl.src = resolvedSrc;
    }

    this.stageEl.dataset.fallback = isFallback ? "true" : "false";

    if (isFallback) {
      const meta = SLOT_META_MAP.get(targetSlot);
      this.badgeIconEl.textContent = meta?.badgeIcon ?? "•";
      this.badgeEl.title = meta?.badgeLabel ?? targetSlot;
      this.badgeEl.hidden = false;
    } else {
      this.badgeEl.hidden = true;
    }
  }
}
