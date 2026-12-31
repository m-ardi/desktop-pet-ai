use std::{
    fs,
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use chrono::{Local, NaiveTime};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

pub const WHITELISTED_TOOLS: [&str; 4] = [
    "set_timer",
    "set_alarm",
    "add_note",
    "change_pet_state",
];

const ALLOWED_PET_STATES: [&str; 8] = [
    "idle",
    "happy",
    "surprised",
    "sleep",
    "thinking",
    "reminder",
    "talking",
    "walk",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalNote {
    pub id: String,
    pub content: String,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalTaskItem {
    pub id: String,
    pub kind: String, // "timer" | "alarm"
    pub label: String,
    pub trigger_at_epoch_ms: u64,
    pub display_time: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolNotificationPayload {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub message: String,
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Gagal membaca folder data aplikasi: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Gagal menyiapkan folder data: {e}"))?;
    Ok(dir)
}

fn notes_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_dir(app)?.join("notes.json"))
}

fn tasks_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_dir(app)?.join("local_tasks.json"))
}

pub fn list_notes(app: &AppHandle) -> Vec<LocalNote> {
    let Ok(path) = notes_file_path(app) else {
        return Vec::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<LocalNote>>(&raw).unwrap_or_default()
}

pub fn delete_note(app: &AppHandle, note_id: &str) -> Result<Vec<LocalNote>, String> {
    let mut notes = list_notes(app);
    notes.retain(|n| n.id != note_id);
    let path = notes_file_path(app)?;
    let json = serde_json::to_string_pretty(&notes).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| format!("Gagal menyimpan catatan: {e}"))?;
    let _ = app.emit("pet://notes-updated", &notes);
    Ok(notes)
}

pub fn list_tasks(app: &AppHandle) -> Vec<LocalTaskItem> {
    let Ok(path) = tasks_file_path(app) else {
        return Vec::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let now = now_millis();
    let tasks: Vec<LocalTaskItem> = serde_json::from_str(&raw).unwrap_or_default();
    tasks
        .into_iter()
        .filter(|t| t.trigger_at_epoch_ms > now)
        .collect()
}

fn save_tasks(app: &AppHandle, tasks: &[LocalTaskItem]) -> Result<(), String> {
    let path = tasks_file_path(app)?;
    let json = serde_json::to_string_pretty(tasks).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| format!("Gagal menyimpan daftar timer/alarm: {e}"))
}

pub fn cancel_task(app: &AppHandle, task_id: &str) -> Result<Vec<LocalTaskItem>, String> {
    let mut tasks = list_tasks(app);
    tasks.retain(|t| t.id != task_id);
    save_tasks(app, &tasks)?;
    let _ = app.emit("pet://tasks-updated", &tasks);
    Ok(tasks)
}

fn remove_task_silent(app: &AppHandle, task_id: &str) {
    let mut tasks = list_tasks(app);
    let before = tasks.len();
    tasks.retain(|t| t.id != task_id);
    if tasks.len() != before {
        let _ = save_tasks(app, &tasks);
        let _ = app.emit("pet://tasks-updated", &tasks);
    }
}

fn schedule_local_task(app: AppHandle, task: LocalTaskItem, delay_secs: u64) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(delay_secs)).await;
        // Cek apakah task belum dibatalkan oleh user
        let still_active = list_tasks(&app).iter().any(|t| t.id == task.id);
        if !still_active {
            return;
        }
        remove_task_silent(&app, &task.id);
        let notif = ToolNotificationPayload {
            id: task.id,
            kind: task.kind.clone(),
            label: task.label.clone(),
            message: if task.kind == "alarm" {
                format!("Alarm {} ({}) berbunyi!", task.display_time, task.label)
            } else {
                format!("Timer '{}' sudah selesai!", task.label)
            },
        };
        let _ = app.emit("pet://ai-state-override", "reminder");
        let _ = app.emit("pet://tool-notification", notif);
    });
}

pub fn is_tool_whitelisted(name: &str) -> bool {
    WHITELISTED_TOOLS.contains(&name)
}

pub fn normalize_pet_state_arg(raw: &str) -> Option<&'static str> {
    let clean = raw.trim().to_ascii_lowercase();
    match clean.as_str() {
        "idle" | "normal" => Some("idle"),
        "happy" | "senang" => Some("happy"),
        "surprised" | "kaget" => Some("surprised"),
        "sleep" | "ngantuk" | "tidur" => Some("sleep"),
        "thinking" | "berpikir" => Some("thinking"),
        "reminder" | "pengingat" => Some("reminder"),
        "talking" | "bicara" => Some("talking"),
        "walk" | "walking" | "jalan" => Some("walk"),
        _ => None,
    }
}

pub fn execute_whitelisted_tool(
    app: &AppHandle,
    name: &str,
    args: &Value,
) -> Result<Value, String> {
    if !is_tool_whitelisted(name) {
        return Err(format!(
            "Fungsi '{name}' ditolak karena tidak ada dalam whitelist."
        ));
    }

    match name {
        "set_timer" => {
            let secs = args
                .get("duration_seconds")
                .and_then(|v| v.as_u64())
                .ok_or_else(|| "Parameter 'duration_seconds' harus berupa angka positif.".to_string())?;
            if secs == 0 || secs > 86_400 {
                return Err("Durasi timer harus antara 1 detik sampai 24 jam.".to_string());
            }
            let label = args
                .get("label")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or("Timer")
                .chars()
                .take(60)
                .collect::<String>();

            let id = format!("timer-{}", now_millis());
            let trigger_at = now_millis() + secs * 1000;
            let mins = secs / 60;
            let rem_s = secs % 60;
            let display_time = if mins > 0 {
                format!("{mins}m {rem_s}d")
            } else {
                format!("{rem_s}d")
            };

            let task = LocalTaskItem {
                id: id.clone(),
                kind: "timer".to_string(),
                label: label.clone(),
                trigger_at_epoch_ms: trigger_at,
                display_time: display_time.clone(),
            };

            let mut tasks = list_tasks(app);
            tasks.push(task.clone());
            save_tasks(app, &tasks)?;
            let _ = app.emit("pet://tasks-updated", &tasks);
            schedule_local_task(app.clone(), task, secs);

            Ok(json!({
                "status": "ok",
                "id": id,
                "label": label,
                "durationSeconds": secs
            }))
        }
        "set_alarm" => {
            let time_str = args
                .get("time_hhmm")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .ok_or_else(|| "Parameter 'time_hhmm' wajib format HH:MM.".to_string())?;
            let parsed_time = NaiveTime::parse_from_str(time_str, "%H:%M")
                .map_err(|_| "Format jam alarm harus HH:MM (contoh 14:30).".to_string())?;
            let label = args
                .get("label")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or("Alarm")
                .chars()
                .take(60)
                .collect::<String>();

            let now_local = Local::now();
            let mut target_dt = now_local
                .date_naive()
                .and_time(parsed_time)
                .and_local_timezone(Local)
                .single()
                .ok_or_else(|| "Gagal menghitung waktu alarm lokal.".to_string())?;

            if target_dt <= now_local {
                target_dt += chrono::Duration::days(1);
            }

            let delay_secs = (target_dt - now_local).num_seconds().max(1) as u64;
            let trigger_at = target_dt.timestamp_millis().max(0) as u64;
            let id = format!("alarm-{}", now_millis());
            let display_time = parsed_time.format("%H:%M").to_string();

            let task = LocalTaskItem {
                id: id.clone(),
                kind: "alarm".to_string(),
                label: label.clone(),
                trigger_at_epoch_ms: trigger_at,
                display_time: display_time.clone(),
            };

            let mut tasks = list_tasks(app);
            tasks.push(task.clone());
            save_tasks(app, &tasks)?;
            let _ = app.emit("pet://tasks-updated", &tasks);
            schedule_local_task(app.clone(), task, delay_secs);

            Ok(json!({
                "status": "ok",
                "id": id,
                "label": label,
                "time": display_time
            }))
        }
        "add_note" => {
            let content = args
                .get("content")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Isi catatan tidak boleh kosong.".to_string())?;
            let clean_content: String = content.chars().take(300).collect();

            let mut notes = list_notes(app);
            let note = LocalNote {
                id: format!("note-{}", now_millis()),
                content: clean_content.clone(),
                created_at: now_millis(),
            };
            notes.insert(0, note.clone());
            notes.truncate(100);

            let path = notes_file_path(app)?;
            let json = serde_json::to_string_pretty(&notes).map_err(|e| e.to_string())?;
            fs::write(path, json).map_err(|e| format!("Gagal menyimpan catatan: {e}"))?;
            let _ = app.emit("pet://notes-updated", &notes);

            Ok(json!({
                "status": "ok",
                "id": note.id,
                "content": clean_content
            }))
        }
        "change_pet_state" => {
            let raw_state = args
                .get("state")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Parameter 'state' wajib diisi.".to_string())?;
            let normalized = normalize_pet_state_arg(raw_state).ok_or_else(|| {
                format!(
                    "State '{}' tidak valid. Pilihan: {}",
                    raw_state,
                    ALLOWED_PET_STATES.join(", ")
                )
            })?;
            let _ = app.emit("pet://ai-state-override", normalized);
            Ok(json!({
                "status": "ok",
                "appliedState": normalized
            }))
        }
        _ => Err("Fungsi tidak diizinkan.".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn whitelist_check_blocks_arbitrary_tools() {
        assert!(is_tool_whitelisted("set_timer"));
        assert!(is_tool_whitelisted("set_alarm"));
        assert!(is_tool_whitelisted("add_note"));
        assert!(is_tool_whitelisted("change_pet_state"));

        assert!(!is_tool_whitelisted("run_shell"));
        assert!(!is_tool_whitelisted("exec_cmd"));
        assert!(!is_tool_whitelisted("delete_file"));
        assert!(!is_tool_whitelisted("read_file"));
    }

    #[test]
    fn normalizes_allowed_pet_states_and_rejects_others() {
        assert_eq!(normalize_pet_state_arg("senang"), Some("happy"));
        assert_eq!(normalize_pet_state_arg("SURPRISED"), Some("surprised"));
        assert_eq!(normalize_pet_state_arg("exec"), None);
    }
}
