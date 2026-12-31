mod ai_config;
mod gemini;
mod local_tools;
mod pet_store;
mod proactive;
mod secrets;
mod tts;

use std::sync::Mutex;

use serde::Serialize;
use tauri::{
    menu::{CheckMenuItem, CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder, PredefinedMenuItem},
    tray::TrayIconBuilder,
    webview::WebviewWindowBuilder,
    AppHandle, Emitter, LogicalSize, Manager, Monitor, PhysicalPosition, Runtime, State, WebviewUrl,
    WebviewWindow,
};

use ai_config::{AiRuntimeState, AiSettings};
use gemini::{ChatReplyPayload, GeminiTestResult};
use local_tools::{LocalNote, LocalTaskItem};
use pet_store::{ActivePetPayload, PetDetailPayload, PetSummary};
use proactive::{
    ProactiveAnalysisResult, ProactiveCaptureRequestEvent, ProactiveRuntimeState,
    ProactiveSettings, ProactiveSettingsPayload,
};
use secrets::ApiKeyStatuses;
use tts::{
    ElevenLabsTestResult, SynthesizeSpeechResult, TtsCacheStats, TtsRuntimeState, TtsSettings,
    TtsSettingsPayload,
};

const PET_WINDOW_LABEL: &str = "pet";
const SETTINGS_WINDOW_LABEL: &str = "settings";
const MENU_START_VOICE: &str = "start_voice";
const MENU_TOGGLE_CHAT: &str = "toggle_chat";
const MENU_OPEN_SETTINGS: &str = "open_settings";
const MENU_TOGGLE_VISIBILITY: &str = "toggle_visibility";
const MENU_HIDE_PET: &str = "hide_pet";
const MENU_TOGGLE_LOCK: &str = "toggle_lock";
const MENU_TOGGLE_MUTE: &str = "toggle_mute";
const MENU_RESET_POSITION: &str = "reset_position";
const MENU_QUIT: &str = "quit";

const COMPACT_WIN_W: f64 = 156.0;
const COMPACT_WIN_H: f64 = 156.0;
const EXPANDED_WIN_W: f64 = 280.0;
const EXPANDED_WIN_H: f64 = 326.0;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SafeBounds {
    pub min_x: i32,
    pub min_y: i32,
    pub max_x: i32,
    pub max_y: i32,
    pub floor_y: i32,
    pub window_width: i32,
    pub window_height: i32,
    pub scale_factor: f64,
    pub current_x: i32,
    pub current_y: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InitialPetState {
    pub locked: bool,
    pub visible: bool,
    pub bounds: SafeBounds,
    pub active_pet: ActivePetPayload,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorAndWindowPos {
    pub cursor_x: f64,
    pub cursor_y: f64,
    pub window_x: i32,
    pub window_y: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettingsPayload {
    pub settings: AiSettings,
    pub key_statuses: ApiKeyStatuses,
    pub remaining_quota: usize,
    pub default_system_prompt: String,
}

struct PetRuntimeState {
    locked: Mutex<bool>,
    visible: Mutex<bool>,
    panel_expanded: Mutex<bool>,
    tray_lock_item: Mutex<Option<CheckMenuItem<tauri::Wry>>>,
    tray_mute_item: Mutex<Option<CheckMenuItem<tauri::Wry>>>,
}

impl PetRuntimeState {
    fn new() -> Self {
        Self {
            locked: Mutex::new(false),
            visible: Mutex::new(true),
            panel_expanded: Mutex::new(false),
            tray_lock_item: Mutex::new(None),
            tray_mute_item: Mutex::new(None),
        }
    }
}

fn find_target_monitor<R: Runtime>(
    window: &WebviewWindow<R>,
    ref_x: i32,
    ref_y: i32,
) -> Option<Monitor> {
    let win_size = window.outer_size().ok()?;
    let center_x = ref_x + (win_size.width as i32 / 2);
    let center_y = ref_y + (win_size.height as i32 / 2);

    if let Ok(monitors) = window.available_monitors() {
        if !monitors.is_empty() {
            for monitor in &monitors {
                let area = monitor.work_area();
                let left = area.position.x;
                let top = area.position.y;
                let right = left + area.size.width as i32;
                let bottom = top + area.size.height as i32;
                if center_x >= left && center_x <= right && center_y >= top && center_y <= bottom {
                    return Some(monitor.clone());
                }
            }

            let mut best: Option<(i64, Monitor)> = None;
            for monitor in monitors {
                let area = monitor.work_area();
                let cx = area.position.x + (area.size.width as i32 / 2);
                let cy = area.position.y + (area.size.height as i32 / 2);
                let dx = (center_x - cx) as i64;
                let dy = (center_y - cy) as i64;
                let dist = dx * dx + dy * dy;
                if best.as_ref().is_none_or(|(d, _)| dist < *d) {
                    best = Some((dist, monitor));
                }
            }
            if let Some((_, monitor)) = best {
                return Some(monitor);
            }
        }
    }

    window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
}

fn compute_bounds_for_monitor<R: Runtime>(
    window: &WebviewWindow<R>,
    monitor: &Monitor,
) -> Result<SafeBounds, String> {
    let area = monitor.work_area();
    let outer_size = window.outer_size().map_err(|e| e.to_string())?;
    let outer_pos = window
        .outer_position()
        .unwrap_or(PhysicalPosition::new(area.position.x, area.position.y));

    let win_w = outer_size.width as i32;
    let win_h = outer_size.height as i32;
    let min_x = area.position.x;
    let min_y = area.position.y;
    let max_x = (area.position.x + area.size.width as i32 - win_w).max(min_x);
    let max_y = (area.position.y + area.size.height as i32 - win_h).max(min_y);

    Ok(SafeBounds {
        min_x,
        min_y,
        max_x,
        max_y,
        floor_y: max_y,
        window_width: win_w,
        window_height: win_h,
        scale_factor: monitor.scale_factor(),
        current_x: outer_pos.x,
        current_y: outer_pos.y,
    })
}

fn compute_safe_bounds<R: Runtime>(window: &WebviewWindow<R>) -> Result<SafeBounds, String> {
    let pos = window
        .outer_position()
        .unwrap_or(PhysicalPosition::new(0, 0));
    let monitor = find_target_monitor(window, pos.x, pos.y)
        .ok_or_else(|| "Monitor tidak ditemukan".to_string())?;
    compute_bounds_for_monitor(window, &monitor)
}

fn default_landing_position(bounds: &SafeBounds) -> (i32, i32) {
    let margin_x = (36.0 * bounds.scale_factor).round() as i32;
    let target_x = (bounds.max_x - margin_x).clamp(bounds.min_x, bounds.max_x);
    let target_y = bounds.floor_y.clamp(bounds.min_y, bounds.max_y);
    (target_x, target_y)
}

fn set_pet_visibility(app: &AppHandle, show: bool) -> Result<(), String> {
    let window = app
        .get_webview_window(PET_WINDOW_LABEL)
        .ok_or_else(|| "Jendela pet tidak ditemukan".to_string())?;

    if show {
        window.show().map_err(|e| e.to_string())?;
        let _ = window.set_always_on_top(true);
    } else {
        window.hide().map_err(|e| e.to_string())?;
    }

    if let Some(state) = app.try_state::<PetRuntimeState>() {
        if let Ok(mut guard) = state.visible.lock() {
            *guard = show;
        }
    }

    let _ = app.emit("pet://visibility-changed", show);
    Ok(())
}

fn set_pet_locked(app: &AppHandle, locked: bool) -> Result<(), String> {
    if let Some(state) = app.try_state::<PetRuntimeState>() {
        if let Ok(mut guard) = state.locked.lock() {
            *guard = locked;
        }
        if let Ok(guard) = state.tray_lock_item.lock() {
            if let Some(item) = guard.as_ref() {
                let _ = item.set_checked(locked);
            }
        }
    }

    let _ = app.emit("pet://lock-changed", locked);
    Ok(())
}

fn sync_tray_mute_checked(app: &AppHandle, muted: bool) {
    if let Some(state) = app.try_state::<PetRuntimeState>() {
        if let Ok(guard) = state.tray_mute_item.lock() {
            if let Some(item) = guard.as_ref() {
                let _ = item.set_checked(muted);
            }
        }
    }
}

fn set_pet_muted(app: &AppHandle, muted: bool) -> Result<TtsSettings, String> {
    let mut settings = tts::load_tts_settings(app);
    settings.muted = muted;
    let saved = tts::save_tts_settings(app, settings)?;
    if muted {
        if let Some(tts_runtime) = app.try_state::<TtsRuntimeState>() {
            tts_runtime.invalidate_pending();
        }
    }
    sync_tray_mute_checked(app, saved.muted);
    let _ = app.emit("pet://tts-settings-changed", &saved);
    Ok(saved)
}

fn reset_pet_to_safe_spot(app: &AppHandle) -> Result<SafeBounds, String> {
    let window = app
        .get_webview_window(PET_WINDOW_LABEL)
        .ok_or_else(|| "Jendela pet tidak ditemukan".to_string())?;

    let monitor = window
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| window.current_monitor().ok().flatten())
        .ok_or_else(|| "Monitor tidak ditemukan".to_string())?;

    let mut bounds = compute_bounds_for_monitor(&window, &monitor)?;
    let (target_x, target_y) = default_landing_position(&bounds);

    window
        .set_position(PhysicalPosition::new(target_x, target_y))
        .map_err(|e| e.to_string())?;

    bounds.current_x = target_x;
    bounds.current_y = target_y;

    let _ = set_pet_visibility(app, true);
    let _ = app.emit("pet://reset-position", &bounds);
    Ok(bounds)
}

fn open_or_focus_settings_window(app: &AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(SETTINGS_WINDOW_LABEL) {
        let _ = existing.show();
        let _ = existing.unminimize();
        let _ = existing.set_focus();
        return Ok(());
    }

    WebviewWindowBuilder::new(
        app,
        SETTINGS_WINDOW_LABEL,
        WebviewUrl::App("settings.html".into()),
    )
    .title("DesktopPet AI — Galeri Pet & Pengaturan")
    .inner_size(900.0, 670.0)
    .min_inner_size(700.0, 520.0)
    .resizable(true)
    .center()
    .build()
    .map_err(|e| format!("Gagal membuka jendela Settings: {e}"))?;

    Ok(())
}

fn emit_active_pet_changed(app: &AppHandle) {
    let payload = pet_store::get_active_pet_payload(app);
    let _ = app.emit("pet://character-changed", &payload);
}

#[tauri::command]
fn get_initial_state(app: AppHandle, window: WebviewWindow) -> Result<InitialPetState, String> {
    let bounds = compute_safe_bounds(&window)?;
    let (locked, visible) = if let Some(state) = app.try_state::<PetRuntimeState>() {
        let l = state.locked.lock().map(|g| *g).unwrap_or(false);
        let v = state.visible.lock().map(|g| *g).unwrap_or(true);
        (l, v)
    } else {
        (false, true)
    };
    let active_pet = pet_store::get_active_pet_payload(&app);

    Ok(InitialPetState {
        locked,
        visible,
        bounds,
        active_pet,
    })
}

#[tauri::command]
fn get_safe_bounds(window: WebviewWindow) -> Result<SafeBounds, String> {
    compute_safe_bounds(&window)
}

#[tauri::command]
fn set_pet_position(window: WebviewWindow, x: i32, y: i32) -> Result<SafeBounds, String> {
    let monitor = find_target_monitor(&window, x, y)
        .ok_or_else(|| "Monitor tidak ditemukan".to_string())?;
    let mut bounds = compute_bounds_for_monitor(&window, &monitor)?;
    let clamped_x = x.clamp(bounds.min_x, bounds.max_x);
    let clamped_y = y.clamp(bounds.min_y, bounds.max_y);

    window
        .set_position(PhysicalPosition::new(clamped_x, clamped_y))
        .map_err(|e| e.to_string())?;

    bounds.current_x = clamped_x;
    bounds.current_y = clamped_y;
    Ok(bounds)
}

#[tauri::command]
fn set_pet_chat_panel_mode(
    app: AppHandle,
    window: WebviewWindow,
    expanded: bool,
) -> Result<SafeBounds, String> {
    let state = app
        .try_state::<PetRuntimeState>()
        .ok_or_else(|| "State runtime pet tidak tersedia".to_string())?;
    let was_expanded = state
        .panel_expanded
        .lock()
        .map(|g| *g)
        .unwrap_or(false);

    if was_expanded == expanded {
        return compute_safe_bounds(&window);
    }

    let old_bounds = compute_safe_bounds(&window)?;
    let old_pos = window
        .outer_position()
        .unwrap_or(PhysicalPosition::new(old_bounds.current_x, old_bounds.current_y));
    let old_size = window
        .outer_size()
        .unwrap_or(tauri::PhysicalSize::new(
            old_bounds.window_width.max(1) as u32,
            old_bounds.window_height.max(1) as u32,
        ));

    // Jangkar di kaki bawah-tengah agar pet tidak melompat posisinya saat jendela melebar/mengecil
    let anchor_bottom_y = old_pos.y + old_size.height as i32;
    let anchor_center_x = old_pos.x + (old_size.width as i32 / 2);

    let (target_w, target_h) = if expanded {
        (EXPANDED_WIN_W, EXPANDED_WIN_H)
    } else {
        (COMPACT_WIN_W, COMPACT_WIN_H)
    };

    window
        .set_size(LogicalSize::new(target_w, target_h))
        .map_err(|e| e.to_string())?;

    if let Ok(mut guard) = state.panel_expanded.lock() {
        *guard = expanded;
    }

    let new_size = window
        .outer_size()
        .unwrap_or(tauri::PhysicalSize::new(
            (target_w * old_bounds.scale_factor).round() as u32,
            (target_h * old_bounds.scale_factor).round() as u32,
        ));

    let desired_x = anchor_center_x - (new_size.width as i32 / 2);
    let desired_y = anchor_bottom_y - new_size.height as i32;

    let monitor = find_target_monitor(&window, desired_x, desired_y)
        .ok_or_else(|| "Monitor tidak ditemukan".to_string())?;
    let mut new_bounds = compute_bounds_for_monitor(&window, &monitor)?;
    let clamped_x = desired_x.clamp(new_bounds.min_x, new_bounds.max_x);
    let clamped_y = desired_y.clamp(new_bounds.min_y, new_bounds.max_y);

    window
        .set_position(PhysicalPosition::new(clamped_x, clamped_y))
        .map_err(|e| e.to_string())?;

    new_bounds.current_x = clamped_x;
    new_bounds.current_y = clamped_y;
    Ok(new_bounds)
}

#[tauri::command]
fn get_cursor_and_window_pos(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<CursorAndWindowPos, String> {
    let cursor = app.cursor_position().map_err(|e| e.to_string())?;
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    Ok(CursorAndWindowPos {
        cursor_x: cursor.x,
        cursor_y: cursor.y,
        window_x: pos.x,
        window_y: pos.y,
    })
}

#[tauri::command]
fn show_pet_context_menu(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let locked = app
        .try_state::<PetRuntimeState>()
        .and_then(|s| s.locked.lock().ok().map(|g| *g))
        .unwrap_or(false);

    let voice_item = MenuItemBuilder::with_id(MENU_START_VOICE, "Bicara Langsung (Mic)")
        .build(&app)
        .map_err(|e| e.to_string())?;
    let chat_item = MenuItemBuilder::with_id(MENU_TOGGLE_CHAT, "Ngobrol dengan Pet")
        .build(&app)
        .map_err(|e| e.to_string())?;
    let settings_item =
        MenuItemBuilder::with_id(MENU_OPEN_SETTINGS, "Galeri Pet & Pengaturan")
            .build(&app)
            .map_err(|e| e.to_string())?;
    let lock_item = CheckMenuItemBuilder::with_id(MENU_TOGGLE_LOCK, "Kunci Posisi (Diam Dulu)")
        .checked(locked)
        .build(&app)
        .map_err(|e| e.to_string())?;
    let muted = tts::load_tts_settings(&app).muted;
    let mute_item = CheckMenuItemBuilder::with_id(MENU_TOGGLE_MUTE, "Bisukan Suara (Mute)")
        .checked(muted)
        .build(&app)
        .map_err(|e| e.to_string())?;
    let reset_item = MenuItemBuilder::with_id(MENU_RESET_POSITION, "Reset Posisi")
        .build(&app)
        .map_err(|e| e.to_string())?;
    let hide_item = MenuItemBuilder::with_id(MENU_HIDE_PET, "Sembunyikan")
        .build(&app)
        .map_err(|e| e.to_string())?;
    let sep = PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?;
    let quit_item = MenuItemBuilder::with_id(MENU_QUIT, "Keluar")
        .build(&app)
        .map_err(|e| e.to_string())?;

    let menu = MenuBuilder::new(&app)
        .items(&[
            &voice_item,
            &chat_item,
            &settings_item,
            &lock_item,
            &mute_item,
            &reset_item,
            &hide_item,
            &sep,
            &quit_item,
        ])
        .build()
        .map_err(|e| e.to_string())?;

    window.popup_menu(&menu).map_err(|e| e.to_string())
}

// === Slice 2: Pet Store Commands ===

#[tauri::command]
fn get_active_pet(app: AppHandle) -> ActivePetPayload {
    pet_store::get_active_pet_payload(&app)
}

#[tauri::command]
fn list_pets(app: AppHandle) -> Result<Vec<PetSummary>, String> {
    pet_store::list_pets(&app)
}

#[tauri::command]
fn get_pet_detail(app: AppHandle, pet_id: String) -> Result<PetDetailPayload, String> {
    pet_store::get_pet_detail(&app, &pet_id)
}

#[tauri::command]
fn select_active_pet(app: AppHandle, pet_id: String) -> Result<ActivePetPayload, String> {
    pet_store::set_active_pet_id(&app, &pet_id)?;
    let payload = pet_store::get_active_pet_payload(&app);
    let _ = app.emit("pet://character-changed", &payload);
    Ok(payload)
}

#[tauri::command]
fn create_custom_pet_from_path(
    app: AppHandle,
    name: String,
    author: String,
    idle_file_path: String,
) -> Result<PetDetailPayload, String> {
    pet_store::create_custom_pet_from_path(&app, &name, &author, &idle_file_path)
}

#[tauri::command]
fn create_custom_pet_from_bytes(
    app: AppHandle,
    name: String,
    author: String,
    idle_bytes: Vec<u8>,
    ext_hint: Option<String>,
) -> Result<PetDetailPayload, String> {
    pet_store::create_custom_pet_from_bytes(
        &app,
        &name,
        &author,
        &idle_bytes,
        ext_hint.as_deref(),
    )
}

#[tauri::command]
fn update_pet_meta(
    app: AppHandle,
    pet_id: String,
    name: String,
    author: String,
) -> Result<PetDetailPayload, String> {
    let detail = pet_store::update_pet_meta(&app, &pet_id, &name, &author)?;
    if detail.is_active {
        emit_active_pet_changed(&app);
    }
    Ok(detail)
}

#[tauri::command]
fn upload_pet_slot_from_path(
    app: AppHandle,
    pet_id: String,
    slot: String,
    file_path: String,
) -> Result<PetDetailPayload, String> {
    let detail = pet_store::upload_pet_slot_from_path(&app, &pet_id, &slot, &file_path)?;
    if detail.is_active {
        emit_active_pet_changed(&app);
    }
    Ok(detail)
}

#[tauri::command]
fn upload_pet_slot_bytes(
    app: AppHandle,
    pet_id: String,
    slot: String,
    bytes: Vec<u8>,
    ext_hint: Option<String>,
) -> Result<PetDetailPayload, String> {
    let detail =
        pet_store::upload_pet_slot_bytes(&app, &pet_id, &slot, &bytes, ext_hint.as_deref())?;
    if detail.is_active {
        emit_active_pet_changed(&app);
    }
    Ok(detail)
}

#[tauri::command]
fn remove_pet_slot(
    app: AppHandle,
    pet_id: String,
    slot: String,
) -> Result<PetDetailPayload, String> {
    let detail = pet_store::remove_pet_slot(&app, &pet_id, &slot)?;
    if detail.is_active {
        emit_active_pet_changed(&app);
    }
    Ok(detail)
}

#[tauri::command]
fn delete_custom_pet(app: AppHandle, pet_id: String) -> Result<bool, String> {
    let was_active = pet_store::delete_custom_pet(&app, &pet_id)?;
    if was_active {
        emit_active_pet_changed(&app);
    }
    Ok(was_active)
}

#[tauri::command]
fn export_pet_zip(app: AppHandle, pet_id: String, dest_zip_path: String) -> Result<(), String> {
    pet_store::export_pet_zip(&app, &pet_id, &dest_zip_path)
}

#[tauri::command]
fn import_pet_zip(app: AppHandle, zip_path: String) -> Result<PetDetailPayload, String> {
    pet_store::import_pet_zip(&app, &zip_path)
}

// === Slice 3: Keychain, AI Settings, Gemini & Whitelisted Tools ===

#[tauri::command]
fn get_api_key_statuses() -> Result<ApiKeyStatuses, String> {
    secrets::get_key_statuses()
}

#[tauri::command]
fn reveal_api_key(provider: String) -> Result<Option<String>, String> {
    secrets::get_api_key(&provider)
}

#[tauri::command]
fn save_api_key(provider: String, value: String) -> Result<ApiKeyStatuses, String> {
    secrets::set_api_key(&provider, &value)?;
    secrets::get_key_statuses()
}

#[tauri::command]
fn delete_api_key(provider: String) -> Result<ApiKeyStatuses, String> {
    secrets::delete_api_key(&provider)?;
    secrets::get_key_statuses()
}

#[tauri::command]
fn get_ai_settings_payload(
    app: AppHandle,
    ai_runtime: State<AiRuntimeState>,
) -> Result<AiSettingsPayload, String> {
    let settings = ai_config::load_ai_settings(&app);
    let key_statuses = secrets::get_key_statuses()?;
    let remaining_quota = ai_runtime.remaining_quota(settings.rate_limit_per_hour);
    Ok(AiSettingsPayload {
        settings,
        key_statuses,
        remaining_quota,
        default_system_prompt: ai_config::DEFAULT_SYSTEM_PROMPT.to_string(),
    })
}

#[tauri::command]
fn save_ai_settings_cmd(
    app: AppHandle,
    ai_runtime: State<AiRuntimeState>,
    settings: AiSettings,
) -> Result<AiSettingsPayload, String> {
    let saved = ai_config::save_ai_settings(&app, settings)?;
    let key_statuses = secrets::get_key_statuses()?;
    let remaining_quota = ai_runtime.remaining_quota(saved.rate_limit_per_hour);
    Ok(AiSettingsPayload {
        settings: saved,
        key_statuses,
        remaining_quota,
        default_system_prompt: ai_config::DEFAULT_SYSTEM_PROMPT.to_string(),
    })
}

#[tauri::command]
async fn test_gemini_connection(override_key: Option<String>) -> Result<GeminiTestResult, String> {
    gemini::test_gemini_connection(override_key).await
}

#[tauri::command]
async fn send_pet_chat(
    app: AppHandle,
    ai_runtime: State<'_, AiRuntimeState>,
    message: String,
) -> Result<ChatReplyPayload, String> {
    gemini::send_chat_to_gemini(&app, &ai_runtime, &message).await
}

#[tauri::command]
async fn send_pet_voice_chat(
    app: AppHandle,
    ai_runtime: State<'_, AiRuntimeState>,
    audio_base64: String,
    mime_type: String,
) -> Result<ChatReplyPayload, String> {
    gemini::send_voice_chat_to_gemini(&app, &ai_runtime, audio_base64, &mime_type).await
}

#[tauri::command]
fn clear_chat_history(ai_runtime: State<AiRuntimeState>) {
    ai_runtime.clear_history();
}

#[tauri::command]
fn list_notes(app: AppHandle) -> Vec<LocalNote> {
    local_tools::list_notes(&app)
}

#[tauri::command]
fn delete_note(app: AppHandle, note_id: String) -> Result<Vec<LocalNote>, String> {
    local_tools::delete_note(&app, &note_id)
}

#[tauri::command]
fn list_tasks(app: AppHandle) -> Vec<LocalTaskItem> {
    local_tools::list_tasks(&app)
}

#[tauri::command]
fn cancel_task(app: AppHandle, task_id: String) -> Result<Vec<LocalTaskItem>, String> {
    local_tools::cancel_task(&app, &task_id)
}

// === Slice 4: ElevenLabs TTS & Cache ===

#[tauri::command]
fn get_tts_settings_payload(
    app: AppHandle,
    tts_runtime: State<TtsRuntimeState>,
) -> Result<TtsSettingsPayload, String> {
    let settings = tts::load_tts_settings(&app);
    let has_elevenlabs_key = secrets::get_api_key("elevenlabs")?.is_some();
    let cache_stats = tts::get_cache_stats(&app);
    let last_subscription = tts_runtime.get_subscription();
    Ok(TtsSettingsPayload {
        settings,
        has_elevenlabs_key,
        cache_stats,
        last_subscription,
    })
}

#[tauri::command]
fn save_tts_settings_cmd(
    app: AppHandle,
    tts_runtime: State<TtsRuntimeState>,
    settings: TtsSettings,
) -> Result<TtsSettingsPayload, String> {
    let saved = tts::save_tts_settings(&app, settings)?;
    if saved.muted || !saved.enabled {
        tts_runtime.invalidate_pending();
    }
    sync_tray_mute_checked(&app, saved.muted);
    let _ = app.emit("pet://tts-settings-changed", &saved);

    let has_elevenlabs_key = secrets::get_api_key("elevenlabs")?.is_some();
    let cache_stats = tts::get_cache_stats(&app);
    let last_subscription = tts_runtime.get_subscription();
    Ok(TtsSettingsPayload {
        settings: saved,
        has_elevenlabs_key,
        cache_stats,
        last_subscription,
    })
}

#[tauri::command]
async fn test_elevenlabs_connection(
    tts_runtime: State<'_, TtsRuntimeState>,
    override_key: Option<String>,
) -> Result<ElevenLabsTestResult, String> {
    tts::test_elevenlabs_connection(&tts_runtime, override_key).await
}

#[tauri::command]
async fn synthesize_pet_speech(
    app: AppHandle,
    tts_runtime: State<'_, TtsRuntimeState>,
    text: String,
    emotion_tag: Option<String>,
) -> Result<SynthesizeSpeechResult, String> {
    tts::synthesize_speech_with_fallback(&app, &tts_runtime, &text, emotion_tag.as_deref()).await
}

#[tauri::command]
fn clear_tts_cache(app: AppHandle) -> Result<TtsCacheStats, String> {
    tts::clear_tts_cache(&app)
}

#[tauri::command]
fn toggle_tts_mute(app: AppHandle, muted: Option<bool>) -> Result<TtsSettings, String> {
    let current = tts::load_tts_settings(&app).muted;
    set_pet_muted(&app, muted.unwrap_or(!current))
}

// === Slice 5: Scheduler Alarm & Persepsi Layar/Kamera Proaktif ===

#[tauri::command]
fn get_proactive_settings_payload(
    app: AppHandle,
    proactive_runtime: State<ProactiveRuntimeState>,
) -> ProactiveSettingsPayload {
    proactive::get_settings_payload(&app, &proactive_runtime)
}

#[tauri::command]
fn save_proactive_settings_cmd(
    app: AppHandle,
    proactive_runtime: State<ProactiveRuntimeState>,
    settings: ProactiveSettings,
) -> Result<ProactiveSettingsPayload, String> {
    let saved = proactive::save_proactive_settings(&app, settings)?;
    proactive_runtime.reset_focus_clock();
    proactive_runtime.mark_check_now();
    let payload = proactive::get_settings_payload(&app, &proactive_runtime);
    let _ = app.emit("pet://proactive-settings-changed", &saved);
    Ok(payload)
}

#[tauri::command]
fn set_proactive_snooze(
    app: AppHandle,
    proactive_runtime: State<ProactiveRuntimeState>,
    minutes: u64,
) -> ProactiveSettingsPayload {
    proactive_runtime.set_snooze_minutes(minutes);
    proactive::get_settings_payload(&app, &proactive_runtime)
}

#[tauri::command]
fn snooze_alarm_5m(
    app: AppHandle,
    proactive_runtime: State<ProactiveRuntimeState>,
    label: String,
    message: String,
) -> ProactiveSettingsPayload {
    proactive_runtime.add_snoozed_reminder(label, message, 5);
    proactive::get_settings_payload(&app, &proactive_runtime)
}

#[tauri::command]
fn trigger_proactive_check_now(app: AppHandle) -> Result<(), String> {
    let cfg = proactive::load_proactive_settings(&app);
    if !cfg.screen_snapshot_enabled && !cfg.camera_snapshot_enabled {
        return Err(
            "Aktifkan minimal salah satu izin (Lihat Layar atau Lihat Kamera) dulu untuk tes proaktif."
                .to_string(),
        );
    }
    let _ = app.emit(
        "pet://proactive-capture-request",
        ProactiveCaptureRequestEvent {
            screen_enabled: cfg.screen_snapshot_enabled,
            camera_enabled: cfg.camera_snapshot_enabled,
            manual_trigger: true,
        },
    );
    Ok(())
}

#[tauri::command]
async fn run_proactive_analysis(
    app: AppHandle,
    ai_runtime: State<'_, AiRuntimeState>,
    proactive_runtime: State<'_, ProactiveRuntimeState>,
    camera_jpeg_base64: Option<String>,
    manual_trigger: bool,
) -> Result<ProactiveAnalysisResult, String> {
    proactive::run_proactive_analysis(
        &app,
        &ai_runtime,
        &proactive_runtime,
        camera_jpeg_base64,
        manual_trigger,
    )
    .await
}

fn handle_menu_action(app: &AppHandle, menu_id: &str) {
    match menu_id {
        MENU_START_VOICE => {
            let _ = set_pet_visibility(app, true);
            if let Some(win) = app.get_webview_window(PET_WINDOW_LABEL) {
                let _ = win.set_focus();
            }
            let _ = app.emit("pet://start-voice", ());
        }
        MENU_TOGGLE_CHAT => {
            let _ = set_pet_visibility(app, true);
            if let Some(win) = app.get_webview_window(PET_WINDOW_LABEL) {
                let _ = win.set_focus();
            }
            let _ = app.emit("pet://toggle-chat", ());
        }
        MENU_OPEN_SETTINGS => {
            let _ = open_or_focus_settings_window(app);
        }
        MENU_TOGGLE_VISIBILITY => {
            let currently_visible = app
                .try_state::<PetRuntimeState>()
                .and_then(|s| s.visible.lock().ok().map(|g| *g))
                .unwrap_or_else(|| {
                    app.get_webview_window(PET_WINDOW_LABEL)
                        .and_then(|w| w.is_visible().ok())
                        .unwrap_or(true)
                });
            let _ = set_pet_visibility(app, !currently_visible);
        }
        MENU_HIDE_PET => {
            let _ = set_pet_visibility(app, false);
        }
        MENU_TOGGLE_LOCK => {
            let next_locked = app
                .try_state::<PetRuntimeState>()
                .and_then(|s| s.locked.lock().ok().map(|g| !*g))
                .unwrap_or(true);
            let _ = set_pet_locked(app, next_locked);
        }
        MENU_TOGGLE_MUTE => {
            let next_muted = !tts::load_tts_settings(app).muted;
            let _ = set_pet_muted(app, next_muted);
        }
        MENU_RESET_POSITION => {
            let _ = reset_pet_to_safe_spot(app);
        }
        MENU_QUIT => {
            app.exit(0);
        }
        _ => {}
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(PetRuntimeState::new())
        .manage(AiRuntimeState::new())
        .manage(TtsRuntimeState::new())
        .manage(ProactiveRuntimeState::new())
        .invoke_handler(tauri::generate_handler![
            get_initial_state,
            get_safe_bounds,
            set_pet_position,
            set_pet_chat_panel_mode,
            get_cursor_and_window_pos,
            show_pet_context_menu,
            get_active_pet,
            list_pets,
            get_pet_detail,
            select_active_pet,
            create_custom_pet_from_path,
            create_custom_pet_from_bytes,
            update_pet_meta,
            upload_pet_slot_from_path,
            upload_pet_slot_bytes,
            remove_pet_slot,
            delete_custom_pet,
            export_pet_zip,
            import_pet_zip,
            get_api_key_statuses,
            reveal_api_key,
            save_api_key,
            delete_api_key,
            get_ai_settings_payload,
            save_ai_settings_cmd,
            test_gemini_connection,
            send_pet_chat,
            send_pet_voice_chat,
            clear_chat_history,
            list_notes,
            delete_note,
            list_tasks,
            cancel_task,
            get_tts_settings_payload,
            save_tts_settings_cmd,
            test_elevenlabs_connection,
            synthesize_pet_speech,
            clear_tts_cache,
            toggle_tts_mute,
            get_proactive_settings_payload,
            save_proactive_settings_cmd,
            set_proactive_snooze,
            snooze_alarm_5m,
            trigger_proactive_check_now,
            run_proactive_analysis,
        ])
        .setup(|app| {
            let handle = app.handle();
            let initial_tts = tts::load_tts_settings(handle);

            let voice_item =
                MenuItemBuilder::with_id(MENU_START_VOICE, "Bicara Langsung (Mic)")
                    .build(handle)?;
            let chat_item =
                MenuItemBuilder::with_id(MENU_TOGGLE_CHAT, "Ngobrol dengan Pet").build(handle)?;
            let settings_item =
                MenuItemBuilder::with_id(MENU_OPEN_SETTINGS, "Galeri Pet & Pengaturan")
                    .build(handle)?;
            let toggle_vis_item =
                MenuItemBuilder::with_id(MENU_TOGGLE_VISIBILITY, "Tampilkan/Sembunyikan Pet")
                    .build(handle)?;
            let lock_item =
                CheckMenuItemBuilder::with_id(MENU_TOGGLE_LOCK, "Kunci Posisi (Diam Dulu)")
                    .checked(false)
                    .build(handle)?;
            let mute_item =
                CheckMenuItemBuilder::with_id(MENU_TOGGLE_MUTE, "Bisukan Suara (Mute)")
                    .checked(initial_tts.muted)
                    .build(handle)?;
            let reset_item =
                MenuItemBuilder::with_id(MENU_RESET_POSITION, "Reset Posisi").build(handle)?;
            let sep = PredefinedMenuItem::separator(handle)?;
            let quit_item = MenuItemBuilder::with_id(MENU_QUIT, "Keluar").build(handle)?;

            if let Some(state) = handle.try_state::<PetRuntimeState>() {
                if let Ok(mut guard) = state.tray_lock_item.lock() {
                    *guard = Some(lock_item.clone());
                }
                if let Ok(mut guard) = state.tray_mute_item.lock() {
                    *guard = Some(mute_item.clone());
                }
            }

            let tray_menu = MenuBuilder::new(handle)
                .items(&[
                    &voice_item,
                    &chat_item,
                    &settings_item,
                    &toggle_vis_item,
                    &lock_item,
                    &mute_item,
                    &reset_item,
                    &sep,
                    &quit_item,
                ])
                .build()?;

            let mut tray_builder = TrayIconBuilder::with_id("pet-tray")
                .menu(&tray_menu)
                .tooltip("DesktopPet AI")
                .show_menu_on_left_click(true);

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            tray_builder.build(handle)?;

            app.on_menu_event(|app_handle, event| {
                handle_menu_action(app_handle, event.id().as_ref());
            });

            if let Some(window) = app.get_webview_window(PET_WINDOW_LABEL) {
                if let Ok(bounds) = compute_safe_bounds(&window) {
                    let (start_x, start_y) = default_landing_position(&bounds);
                    let _ = window.set_position(PhysicalPosition::new(start_x, start_y));
                }
            }

            proactive::spawn_proactive_scheduler(handle.clone());

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
