use std::{
    collections::VecDeque,
    fs,
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

pub const DEFAULT_SYSTEM_PROMPT: &str = "Kamu adalah teman kecil di desktop yang ceria, santai, dan perhatian. Jawab singkat dalam 1 sampai 2 kalimat bahasa Indonesia yang natural tanpa markdown atau emoji.";
pub const DEFAULT_HISTORY_WINDOW: usize = 8;
pub const DEFAULT_RATE_LIMIT_PER_HOUR: usize = 30;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettings {
    #[serde(default)]
    pub model_id: String,
    #[serde(default = "default_system_prompt")]
    pub system_prompt: String,
    #[serde(default = "default_history_window")]
    pub history_window: usize,
    #[serde(default = "default_rate_limit_per_hour")]
    pub rate_limit_per_hour: usize,
}

fn default_system_prompt() -> String {
    DEFAULT_SYSTEM_PROMPT.to_string()
}

fn default_history_window() -> usize {
    DEFAULT_HISTORY_WINDOW
}

fn default_rate_limit_per_hour() -> usize {
    DEFAULT_RATE_LIMIT_PER_HOUR
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            model_id: String::new(),
            system_prompt: default_system_prompt(),
            history_window: DEFAULT_HISTORY_WINDOW,
            rate_limit_per_hour: DEFAULT_RATE_LIMIT_PER_HOUR,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatTurn {
    pub role: String, // "user" | "model"
    pub text: String,
}

pub struct AiRuntimeState {
    pub history: Mutex<Vec<ChatTurn>>,
    request_timestamps_secs: Mutex<VecDeque<u64>>,
}

impl AiRuntimeState {
    pub fn new() -> Self {
        Self {
            history: Mutex::new(Vec::new()),
            request_timestamps_secs: Mutex::new(VecDeque::new()),
        }
    }

    fn now_secs() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0)
    }

    fn prune_locked(queue: &mut VecDeque<u64>, now: u64) {
        let cutoff = now.saturating_sub(3600);
        while let Some(&front) = queue.front() {
            if front < cutoff {
                queue.pop_front();
            } else {
                break;
            }
        }
    }

    pub fn remaining_quota(&self, limit_per_hour: usize) -> usize {
        let now = Self::now_secs();
        let Ok(mut guard) = self.request_timestamps_secs.lock() else {
            return limit_per_hour;
        };
        Self::prune_locked(&mut guard, now);
        limit_per_hour.saturating_sub(guard.len())
    }

    pub fn try_consume_quota(&self, limit_per_hour: usize) -> Result<usize, String> {
        let now = Self::now_secs();
        let mut guard = self
            .request_timestamps_secs
            .lock()
            .map_err(|_| "Gagal membaca status rate limit.".to_string())?;
        Self::prune_locked(&mut guard, now);
        if guard.len() >= limit_per_hour {
            return Err(format!(
                "Batas pemakaian {limit_per_hour} pesan per jam tercapai. Istirahat sebentar ya."
            ));
        }
        guard.push_back(now);
        Ok(limit_per_hour.saturating_sub(guard.len()))
    }

    pub fn get_sliding_history(&self, max_turns: usize) -> Vec<ChatTurn> {
        let Ok(guard) = self.history.lock() else {
            return Vec::new();
        };
        let len = guard.len();
        let start = len.saturating_sub(max_turns);
        guard[start..].to_vec()
    }

    pub fn append_turns(&self, user_text: &str, model_text: &str, max_keep: usize) {
        if let Ok(mut guard) = self.history.lock() {
            guard.push(ChatTurn {
                role: "user".to_string(),
                text: user_text.to_string(),
            });
            guard.push(ChatTurn {
                role: "model".to_string(),
                text: model_text.to_string(),
            });
            let cap = max_keep.max(2);
            if guard.len() > cap {
                let drop_count = guard.len() - cap;
                guard.drain(0..drop_count);
            }
        }
    }

    pub fn clear_history(&self) {
        if let Ok(mut guard) = self.history.lock() {
            guard.clear();
        }
    }
}

fn ai_settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Gagal membaca folder data aplikasi: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Gagal menyiapkan folder data: {e}"))?;
    Ok(dir.join("ai_settings.json"))
}

pub fn sanitize_settings(mut cfg: AiSettings) -> AiSettings {
    cfg.model_id = cfg
        .model_id
        .trim()
        .trim_start_matches("models/")
        .chars()
        .take(80)
        .collect();
    let prompt = cfg.system_prompt.trim();
    cfg.system_prompt = if prompt.is_empty() {
        DEFAULT_SYSTEM_PROMPT.to_string()
    } else {
        prompt.chars().take(600).collect()
    };
    cfg.history_window = cfg.history_window.clamp(2, 20);
    cfg.rate_limit_per_hour = cfg.rate_limit_per_hour.clamp(5, 120);
    cfg
}

pub fn load_ai_settings(app: &AppHandle) -> AiSettings {
    let Ok(path) = ai_settings_path(app) else {
        return AiSettings::default();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return AiSettings::default();
    };
    let Ok(parsed) = serde_json::from_str::<AiSettings>(&raw) else {
        return AiSettings::default();
    };
    sanitize_settings(parsed)
}

pub fn save_ai_settings(app: &AppHandle, settings: AiSettings) -> Result<AiSettings, String> {
    let clean = sanitize_settings(settings);
    let path = ai_settings_path(app)?;
    let json = serde_json::to_string_pretty(&clean)
        .map_err(|e| format!("Gagal menyusun ai_settings.json: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Gagal menyimpan pengaturan AI: {e}"))?;
    Ok(clean)
}
