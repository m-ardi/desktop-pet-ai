use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use chrono::{Local, NaiveTime};
use image::{codecs::jpeg::JpegEncoder, imageops::FilterType, DynamicImage};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::{
    ai_config::AiRuntimeState,
    gemini,
    pet_store::encode_base64,
    tts,
};

pub const DEFAULT_PROACTIVE_INTERVAL_MINUTES: u32 = 45;
pub const DEFAULT_COOLDOWN_MINUTES: u32 = 15;
pub const DEFAULT_FOCUS_INTERVAL_MINUTES: u32 = 45;
pub const DEFAULT_FOCUS_MESSAGE: &str =
    "Waktunya istirahat sebentar! Peregangan dan minum air putih dulu ya.";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyAlarmItem {
    pub id: String,
    pub time_hhmm: String,
    pub label: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

fn default_true() -> bool {
    true
}

fn default_proactive_interval() -> u32 {
    DEFAULT_PROACTIVE_INTERVAL_MINUTES
}

fn default_cooldown() -> u32 {
    DEFAULT_COOLDOWN_MINUTES
}

fn default_focus_interval() -> u32 {
    DEFAULT_FOCUS_INTERVAL_MINUTES
}

fn default_focus_message() -> String {
    DEFAULT_FOCUS_MESSAGE.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProactiveSettings {
    /// Default OFF sesuai aturan privasi wajib
    #[serde(default)]
    pub screen_snapshot_enabled: bool,
    /// Default OFF sesuai aturan privasi wajib
    #[serde(default)]
    pub camera_snapshot_enabled: bool,
    /// Default aman 45 menit (rentang 30-60 menit disarankan)
    #[serde(default = "default_proactive_interval")]
    pub proactive_interval_minutes: u32,
    #[serde(default = "default_cooldown")]
    pub cooldown_minutes: u32,
    #[serde(default)]
    pub focus_reminder_enabled: bool,
    #[serde(default = "default_focus_interval")]
    pub focus_interval_minutes: u32,
    #[serde(default = "default_focus_message")]
    pub focus_message: String,
    #[serde(default)]
    pub daily_alarms: Vec<DailyAlarmItem>,
}

impl Default for ProactiveSettings {
    fn default() -> Self {
        Self {
            screen_snapshot_enabled: false,
            camera_snapshot_enabled: false,
            proactive_interval_minutes: DEFAULT_PROACTIVE_INTERVAL_MINUTES,
            cooldown_minutes: DEFAULT_COOLDOWN_MINUTES,
            focus_reminder_enabled: false,
            focus_interval_minutes: DEFAULT_FOCUS_INTERVAL_MINUTES,
            focus_message: DEFAULT_FOCUS_MESSAGE.to_string(),
            daily_alarms: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProactiveSettingsPayload {
    pub settings: ProactiveSettings,
    pub snooze_until_epoch_ms: u64,
    pub last_comment_epoch_ms: u64,
    pub is_snoozed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProactiveAlarmEvent {
    pub id: String,
    pub kind: String, // "focus" | "daily_alarm" | "snoozed"
    pub label: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProactiveCaptureRequestEvent {
    pub screen_enabled: bool,
    pub camera_enabled: bool,
    pub manual_trigger: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProactiveAnalysisResult {
    pub silent: bool,
    pub reply_text: Option<String>,
    pub emotion_tag: Option<String>,
    pub pet_state: Option<String>,
    pub skipped_reason: Option<String>,
    pub used_screen: bool,
    pub used_camera: bool,
}

#[derive(Debug, Clone)]
struct PendingSnoozeReminder {
    id: String,
    label: String,
    message: String,
    fire_at_epoch_ms: u64,
}

pub struct ProactiveRuntimeState {
    snooze_until_epoch_ms: Mutex<u64>,
    last_proactive_comment_ms: Mutex<u64>,
    last_proactive_check_ms: Mutex<u64>,
    last_focus_fired_ms: Mutex<u64>,
    last_alarm_fired_minute: Mutex<HashMap<String, String>>,
    pending_snoozes: Mutex<Vec<PendingSnoozeReminder>>,
}

impl ProactiveRuntimeState {
    pub fn new() -> Self {
        let now = now_millis();
        Self {
            snooze_until_epoch_ms: Mutex::new(0),
            last_proactive_comment_ms: Mutex::new(0),
            last_proactive_check_ms: Mutex::new(now),
            last_focus_fired_ms: Mutex::new(now),
            last_alarm_fired_minute: Mutex::new(HashMap::new()),
            pending_snoozes: Mutex::new(Vec::new()),
        }
    }

    pub fn snooze_until(&self) -> u64 {
        self.snooze_until_epoch_ms.lock().map(|g| *g).unwrap_or(0)
    }

    pub fn is_snoozed(&self) -> bool {
        self.snooze_until() > now_millis()
    }

    pub fn set_snooze_minutes(&self, minutes: u64) -> u64 {
        let until = if minutes == 0 {
            0
        } else {
            now_millis().saturating_add(minutes * 60_000)
        };
        if let Ok(mut g) = self.snooze_until_epoch_ms.lock() {
            *g = until;
        }
        until
    }

    pub fn add_snoozed_reminder(&self, label: String, message: String, minutes: u64) -> u64 {
        let fire_at = now_millis().saturating_add(minutes.max(1) * 60_000);
        if let Ok(mut g) = self.pending_snoozes.lock() {
            g.push(PendingSnoozeReminder {
                id: format!("snooze-{}", now_millis()),
                label,
                message,
                fire_at_epoch_ms: fire_at,
            });
            if g.len() > 20 {
                g.remove(0);
            }
        }
        // Menghormati snooze: tunda proaktif juga selama 5 menit
        self.set_snooze_minutes(minutes);
        fire_at
    }

    pub fn last_comment_ms(&self) -> u64 {
        self.last_proactive_comment_ms
            .lock()
            .map(|g| *g)
            .unwrap_or(0)
    }

    pub fn mark_comment_now(&self) {
        if let Ok(mut g) = self.last_proactive_comment_ms.lock() {
            *g = now_millis();
        }
    }

    pub fn mark_check_now(&self) {
        if let Ok(mut g) = self.last_proactive_check_ms.lock() {
            *g = now_millis();
        }
    }

    pub fn reset_focus_clock(&self) {
        if let Ok(mut g) = self.last_focus_fired_ms.lock() {
            *g = now_millis();
        }
    }
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Gagal membaca folder data aplikasi: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Gagal menyiapkan folder data: {e}"))?;
    Ok(dir.join("proactive_settings.json"))
}

pub fn sanitize_proactive_settings(mut cfg: ProactiveSettings) -> ProactiveSettings {
    cfg.proactive_interval_minutes = cfg.proactive_interval_minutes.clamp(5, 180);
    cfg.cooldown_minutes = cfg.cooldown_minutes.clamp(5, 120);
    cfg.focus_interval_minutes = cfg.focus_interval_minutes.clamp(5, 240);

    let msg = cfg.focus_message.trim();
    cfg.focus_message = if msg.is_empty() {
        DEFAULT_FOCUS_MESSAGE.to_string()
    } else {
        msg.chars().take(180).collect()
    };

    cfg.daily_alarms = cfg
        .daily_alarms
        .into_iter()
        .filter_map(|mut a| {
            let parsed = NaiveTime::parse_from_str(a.time_hhmm.trim(), "%H:%M").ok()?;
            a.time_hhmm = parsed.format("%H:%M").to_string();
            let label = a.label.trim();
            a.label = if label.is_empty() {
                "Pengingat Harian".to_string()
            } else {
                label.chars().take(60).collect()
            };
            if a.id.trim().is_empty() {
                a.id = format!("dalarm-{}", now_millis());
            }
            Some(a)
        })
        .take(20)
        .collect();

    cfg
}

pub fn load_proactive_settings(app: &AppHandle) -> ProactiveSettings {
    let Ok(path) = settings_path(app) else {
        return ProactiveSettings::default();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return ProactiveSettings::default();
    };
    let Ok(parsed) = serde_json::from_str::<ProactiveSettings>(&raw) else {
        return ProactiveSettings::default();
    };
    sanitize_proactive_settings(parsed)
}

pub fn save_proactive_settings(
    app: &AppHandle,
    settings: ProactiveSettings,
) -> Result<ProactiveSettings, String> {
    let clean = sanitize_proactive_settings(settings);
    let path = settings_path(app)?;
    let json = serde_json::to_string_pretty(&clean)
        .map_err(|e| format!("Gagal menyusun proactive_settings.json: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Gagal menyimpan pengaturan proaktif: {e}"))?;
    Ok(clean)
}

pub fn get_settings_payload(
    app: &AppHandle,
    runtime: &ProactiveRuntimeState,
) -> ProactiveSettingsPayload {
    let settings = load_proactive_settings(app);
    let snooze_until_epoch_ms = runtime.snooze_until();
    let last_comment_epoch_ms = runtime.last_comment_ms();
    ProactiveSettingsPayload {
        settings,
        snooze_until_epoch_ms,
        last_comment_epoch_ms,
        is_snoozed: snooze_until_epoch_ms > now_millis(),
    }
}

/// Mengambil 1 snapshot layar kecil terkompresi JPEG sepenuhnya di RAM (TIDAK pernah menulis ke disk).
pub fn capture_screen_jpeg_base64() -> Result<String, String> {
    let monitors = xcap::Monitor::all()
        .map_err(|_| "Izin tangkap layar tidak tersedia atau ditolak OS.".to_string())?;
    let monitor = monitors
        .iter()
        .find(|m| m.is_primary().unwrap_or(false))
        .or_else(|| monitors.first())
        .ok_or_else(|| "Monitor utama tidak ditemukan.".to_string())?;

    let rgba = monitor
        .capture_image()
        .map_err(|_| "Gagal menangkap snapshot layar (pastikan izin layar diizinkan OS).".to_string())?;

    let dynamic = DynamicImage::ImageRgba8(rgba);
    let resized = if dynamic.width() > 640 {
        let target_h = ((dynamic.height() as f64 / dynamic.width() as f64) * 640.0)
            .round()
            .max(1.0) as u32;
        dynamic.resize(640, target_h, FilterType::Triangle)
    } else {
        dynamic
    };

    let rgb = resized.to_rgb8();
    let mut jpeg_bytes: Vec<u8> = Vec::with_capacity(32 * 1024);
    let mut encoder = JpegEncoder::new_with_quality(&mut jpeg_bytes, 65);
    encoder
        .encode_image(&rgb)
        .map_err(|_| "Gagal mengompresi snapshot layar ke JPEG.".to_string())?;

    let encoded = encode_base64(&jpeg_bytes);
    // Buffer jpeg_bytes, rgb, resized langsung di-drop saat fungsi selesai (tidak pernah ditulis ke disk)
    Ok(encoded)
}

pub async fn run_proactive_analysis(
    app: &AppHandle,
    ai_runtime: &AiRuntimeState,
    proactive_runtime: &ProactiveRuntimeState,
    camera_jpeg_base64: Option<String>,
    manual_trigger: bool,
) -> Result<ProactiveAnalysisResult, String> {
    let cfg = load_proactive_settings(app);
    proactive_runtime.mark_check_now();

    if !cfg.screen_snapshot_enabled && !cfg.camera_snapshot_enabled {
        return Ok(ProactiveAnalysisResult {
            silent: true,
            reply_text: None,
            emotion_tag: None,
            pet_state: None,
            skipped_reason: Some("Izin lihat layar dan kamera keduanya nonaktif.".to_string()),
            used_screen: false,
            used_camera: false,
        });
    }

    if !manual_trigger {
        if proactive_runtime.is_snoozed() {
            return Ok(ProactiveAnalysisResult {
                silent: true,
                reply_text: None,
                emotion_tag: None,
                pet_state: None,
                skipped_reason: Some("Sedang dalam mode Snooze.".to_string()),
                used_screen: false,
                used_camera: false,
            });
        }
        if tts::load_tts_settings(app).muted {
            return Ok(ProactiveAnalysisResult {
                silent: true,
                reply_text: None,
                emotion_tag: None,
                pet_state: None,
                skipped_reason: Some("Suara sedang di-Mute, komentar proaktif ditunda.".to_string()),
                used_screen: false,
                used_camera: false,
            });
        }

        let cooldown_ms = (cfg.cooldown_minutes as u64) * 60_000;
        let last_comment = proactive_runtime.last_comment_ms();
        if last_comment > 0 && now_millis().saturating_sub(last_comment) < cooldown_ms {
            return Ok(ProactiveAnalysisResult {
                silent: true,
                reply_text: None,
                emotion_tag: None,
                pet_state: None,
                skipped_reason: Some("Masih dalam masa cooldown proaktif.".to_string()),
                used_screen: false,
                used_camera: false,
            });
        }
    }

    let mut images_jpeg_b64: Vec<String> = Vec::new();
    let mut used_screen = false;
    let mut used_camera = false;

    if cfg.screen_snapshot_enabled {
        if let Ok(screen_b64) = tokio::task::spawn_blocking(capture_screen_jpeg_base64)
            .await
            .unwrap_or_else(|_| Err("Gagal menjalankan task tangkap layar".to_string()))
        {
            if !screen_b64.is_empty() {
                images_jpeg_b64.push(screen_b64);
                used_screen = true;
            }
        }
    }

    if cfg.camera_snapshot_enabled {
        if let Some(cam_b64) = camera_jpeg_base64 {
            let trimmed = cam_b64.trim();
            // Batasi ukuran payload base64 kamera (~700KB max)
            if !trimmed.is_empty() && trimmed.len() <= 950_000 {
                images_jpeg_b64.push(trimmed.to_string());
                used_camera = true;
            }
        }
    }

    if images_jpeg_b64.is_empty() {
        return Ok(ProactiveAnalysisResult {
            silent: true,
            reply_text: None,
            emotion_tag: None,
            pet_state: None,
            skipped_reason: Some(
                "Tidak ada snapshot yang berhasil diambil (izin layar/kamera mungkin ditolak OS)."
                    .to_string(),
            ),
            used_screen,
            used_camera,
        });
    }

    let analysis = gemini::analyze_proactive_snapshots(
        app,
        ai_runtime,
        images_jpeg_b64,
        used_screen,
        used_camera,
    )
    .await;
    // `images_jpeg_b64` sudah dipindahkan dan langsung di-drop begitu request Gemini selesai.

    match analysis {
        Ok(res) => {
            if res.is_silent {
                Ok(ProactiveAnalysisResult {
                    silent: true,
                    reply_text: None,
                    emotion_tag: None,
                    pet_state: None,
                    skipped_reason: Some("Pet memilih [DIAM] karena tidak ada hal penting untuk dikomentari.".to_string()),
                    used_screen,
                    used_camera,
                })
            } else {
                proactive_runtime.mark_comment_now();
                Ok(ProactiveAnalysisResult {
                    silent: false,
                    reply_text: Some(res.reply_text),
                    emotion_tag: Some(res.emotion_tag),
                    pet_state: Some(res.pet_state),
                    skipped_reason: None,
                    used_screen,
                    used_camera,
                })
            }
        }
        Err(err_msg) => {
            if manual_trigger {
                Err(err_msg)
            } else {
                // Aturan error global: saat offline/API error/kuota habis, diam dengan aman tanpa crash
                Ok(ProactiveAnalysisResult {
                    silent: true,
                    reply_text: None,
                    emotion_tag: None,
                    pet_state: None,
                    skipped_reason: Some(err_msg),
                    used_screen,
                    used_camera,
                })
            }
        }
    }
}

pub fn spawn_proactive_scheduler(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(15));
        // Skip tick pertama segera saat startup
        interval.tick().await;

        loop {
            interval.tick().await;

            let Some(runtime) = app.try_state::<ProactiveRuntimeState>() else {
                continue;
            };
            let now = now_millis();

            // 1. Cek snoozed reminder yang jatuh tempo
            let due_snoozes: Vec<PendingSnoozeReminder> = {
                if let Ok(mut guard) = runtime.pending_snoozes.lock() {
                    let mut due = Vec::new();
                    let mut keep = Vec::new();
                    for item in guard.drain(..) {
                        if item.fire_at_epoch_ms <= now {
                            due.push(item);
                        } else {
                            keep.push(item);
                        }
                    }
                    *guard = keep;
                    due
                } else {
                    Vec::new()
                }
            };

            for item in due_snoozes {
                let _ = app.emit(
                    "pet://proactive-alarm",
                    ProactiveAlarmEvent {
                        id: item.id,
                        kind: "snoozed".to_string(),
                        label: item.label,
                        message: item.message,
                    },
                );
            }

            let cfg = load_proactive_settings(&app);

            // 2. Cek alarm harian (HH:MM)
            let local_now = Local::now();
            let current_hhmm = local_now.format("%H:%M").to_string();
            let current_day_min = local_now.format("%Y-%m-%d %H:%M").to_string();

            for alarm in &cfg.daily_alarms {
                if !alarm.enabled || alarm.time_hhmm != current_hhmm {
                    continue;
                }
                let should_fire = if let Ok(mut guard) = runtime.last_alarm_fired_minute.lock() {
                    if guard.get(&alarm.id).map(|s| s.as_str()) == Some(current_day_min.as_str()) {
                        false
                    } else {
                        guard.insert(alarm.id.clone(), current_day_min.clone());
                        true
                    }
                } else {
                    false
                };

                if should_fire {
                    let _ = app.emit(
                        "pet://proactive-alarm",
                        ProactiveAlarmEvent {
                            id: alarm.id.clone(),
                            kind: "daily_alarm".to_string(),
                            label: alarm.label.clone(),
                            message: format!(
                                "Pengingat jam {}: {}",
                                alarm.time_hhmm, alarm.label
                            ),
                        },
                    );
                }
            }

            // 3. Cek timer fokus/istirahat berulang (tanpa kamera)
            if cfg.focus_reminder_enabled && !runtime.is_snoozed() {
                let focus_interval_ms = (cfg.focus_interval_minutes as u64) * 60_000;
                let should_fire_focus = if let Ok(mut guard) = runtime.last_focus_fired_ms.lock() {
                    if now.saturating_sub(*guard) >= focus_interval_ms {
                        *guard = now;
                        true
                    } else {
                        false
                    }
                } else {
                    false
                };

                if should_fire_focus {
                    let _ = app.emit(
                        "pet://proactive-alarm",
                        ProactiveAlarmEvent {
                            id: format!("focus-{now}"),
                            kind: "focus".to_string(),
                            label: format!("Pengingat Fokus ({} menit)", cfg.focus_interval_minutes),
                            message: cfg.focus_message.clone(),
                        },
                    );
                }
            }

            // 4. Cek jadwal proaktif layar/kamera (OFF default, hormati Snooze & Mute & Cooldown)
            if (cfg.screen_snapshot_enabled || cfg.camera_snapshot_enabled)
                && !runtime.is_snoozed()
                && !tts::load_tts_settings(&app).muted
            {
                let check_interval_ms = (cfg.proactive_interval_minutes as u64) * 60_000;
                let cooldown_ms = (cfg.cooldown_minutes as u64) * 60_000;
                let last_comment = runtime.last_comment_ms();
                let cooldown_ok =
                    last_comment == 0 || now.saturating_sub(last_comment) >= cooldown_ms;

                if cooldown_ok {
                    let should_check =
                        if let Ok(mut guard) = runtime.last_proactive_check_ms.lock() {
                            if now.saturating_sub(*guard) >= check_interval_ms {
                                *guard = now;
                                true
                            } else {
                                false
                            }
                        } else {
                            false
                        };

                    if should_check {
                        let _ = app.emit(
                            "pet://proactive-capture-request",
                            ProactiveCaptureRequestEvent {
                                screen_enabled: cfg.screen_snapshot_enabled,
                                camera_enabled: cfg.camera_snapshot_enabled,
                                manual_trigger: false,
                            },
                        );
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_keep_screen_and_camera_off_with_safe_interval() {
        let def = ProactiveSettings::default();
        assert!(!def.screen_snapshot_enabled);
        assert!(!def.camera_snapshot_enabled);
        assert!(def.proactive_interval_minutes >= 30 && def.proactive_interval_minutes <= 60);
        assert!(!def.focus_reminder_enabled);
    }

    #[test]
    fn sanitizes_intervals_and_filters_invalid_daily_alarms() {
        let raw = ProactiveSettings {
            screen_snapshot_enabled: false,
            camera_snapshot_enabled: false,
            proactive_interval_minutes: 1,
            cooldown_minutes: 1,
            focus_reminder_enabled: true,
            focus_interval_minutes: 999,
            focus_message: "   ".to_string(),
            daily_alarms: vec![
                DailyAlarmItem {
                    id: "a1".into(),
                    time_hhmm: "9:5".into(),
                    label: "Minum air".into(),
                    enabled: true,
                },
                DailyAlarmItem {
                    id: "a2".into(),
                    time_hhmm: "25:99".into(),
                    label: "Tidak valid".into(),
                    enabled: true,
                },
            ],
        };

        let clean = sanitize_proactive_settings(raw);
        assert_eq!(clean.proactive_interval_minutes, 5);
        assert_eq!(clean.cooldown_minutes, 5);
        assert_eq!(clean.focus_interval_minutes, 240);
        assert_eq!(clean.focus_message, DEFAULT_FOCUS_MESSAGE);
        assert_eq!(clean.daily_alarms.len(), 1);
        assert_eq!(clean.daily_alarms[0].time_hhmm, "09:05");
    }
}
