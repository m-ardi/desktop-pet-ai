import { invoke } from "@tauri-apps/api/core";
import type { PetStateMachine } from "./pet-machine";
import type { CursorAndWindowPos } from "./types";

const DRAG_THRESHOLD_PX = 5;
const PETTING_WINDOW_MS = 900;
const PETTING_MIN_STEP_PX = 4;
const PETTING_REQUIRED_REVERSALS = 2;

export function attachPetInteractions(
  hitboxEl: HTMLElement,
  machine: PetStateMachine,
): () => void {
  let pointerDown = false;
  let activePointerId: number | null = null;
  let dragStarted = false;
  let downClientX = 0;
  let downClientY = 0;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  let dragInitReady = false;
  let dragCancelled = false;

  // Pelacak elusan bolak-balik di atas kepala karakter
  let lastPetX: number | null = null;
  let lastPetDir: -1 | 0 | 1 = 0;
  let reversalTimestamps: number[] = [];

  const isInHeadZone = (clientY: number): boolean => {
    const rect = hitboxEl.getBoundingClientRect();
    const relY = clientY - rect.top;
    return relY >= 12 && relY <= rect.height * 0.62;
  };

  const resetPettingTracker = () => {
    lastPetX = null;
    lastPetDir = 0;
    reversalTimestamps = [];
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;

    pointerDown = true;
    activePointerId = e.pointerId;
    dragStarted = false;
    dragInitReady = false;
    dragCancelled = false;
    downClientX = e.clientX;
    downClientY = e.clientY;
    resetPettingTracker();

    try {
      hitboxEl.setPointerCapture(e.pointerId);
    } catch {
      // Abaikan jika browser tidak mengizinkan capture
    }

    invoke<CursorAndWindowPos>("get_cursor_and_window_pos")
      .then((snapshot) => {
        if (dragCancelled || !pointerDown) return;
        dragOffsetX = snapshot.cursorX - snapshot.windowX;
        dragOffsetY = snapshot.cursorY - snapshot.windowY;
        dragInitReady = true;
      })
      .catch(() => {
        const pos = machine.getPosition();
        dragOffsetX = e.clientX;
        dragOffsetY = e.clientY;
        if (!dragCancelled && pointerDown) {
          machine.moveDraggedTo(pos.x, pos.y);
        }
      });
  };

  const onPointerMove = (e: PointerEvent) => {
    // 1. Jika mouse tidak ditekan, deteksi elusan di atas kepala
    if (!pointerDown || e.buttons === 0) {
      if (!isInHeadZone(e.clientY)) {
        resetPettingTracker();
        return;
      }

      if (lastPetX === null) {
        lastPetX = e.clientX;
        return;
      }

      const dx = e.clientX - lastPetX;
      if (Math.abs(dx) < PETTING_MIN_STEP_PX) {
        return;
      }

      const dir: -1 | 1 = dx > 0 ? 1 : -1;
      lastPetX = e.clientX;

      if (lastPetDir !== 0 && dir !== lastPetDir) {
        const now = performance.now();
        reversalTimestamps.push(now);
        reversalTimestamps = reversalTimestamps.filter(
          (t) => now - t <= PETTING_WINDOW_MS,
        );
        if (reversalTimestamps.length >= PETTING_REQUIRED_REVERSALS) {
          machine.triggerHappy(true);
          reversalTimestamps = [];
        }
      }
      lastPetDir = dir;
      return;
    }

    // 2. Jika mouse sedang ditekan, cek ambang batas drag
    const dist = Math.hypot(e.clientX - downClientX, e.clientY - downClientY);
    if (!dragStarted && dist > DRAG_THRESHOLD_PX) {
      dragStarted = true;
      machine.beginDrag();
    }

    if (dragStarted && dragInitReady) {
      invoke<CursorAndWindowPos>("get_cursor_and_window_pos")
        .then((snapshot) => {
          if (!pointerDown || !dragStarted) return;
          machine.moveDraggedTo(
            snapshot.cursorX - dragOffsetX,
            snapshot.cursorY - dragOffsetY,
          );
        })
        .catch(() => {
          // Abaikan error IPC sesaat
        });
    }
  };

  const finishPointer = () => {
    if (!pointerDown) return;
    pointerDown = false;
    dragCancelled = true;

    if (activePointerId !== null) {
      try {
        if (hitboxEl.hasPointerCapture(activePointerId)) {
          hitboxEl.releasePointerCapture(activePointerId);
        }
      } catch {
        // Abaikan jika sudah terlepas
      }
      activePointerId = null;
    }

    if (dragStarted) {
      dragStarted = false;
      void machine.endDrag();
    } else {
      // Klik ringan
      machine.triggerHappy(true);
    }
  };

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    void invoke("show_pet_context_menu").catch(() => {
      // Abaikan jika popup menu gagal terbuka
    });
  };

  hitboxEl.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", finishPointer);
  window.addEventListener("pointercancel", finishPointer);
  hitboxEl.addEventListener("pointerleave", resetPettingTracker);
  hitboxEl.addEventListener("contextmenu", onContextMenu);

  return () => {
    hitboxEl.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", finishPointer);
    window.removeEventListener("pointercancel", finishPointer);
    hitboxEl.removeEventListener("pointerleave", resetPettingTracker);
    hitboxEl.removeEventListener("contextmenu", onContextMenu);
  };
}
