use std::{
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::{Duration, SystemTime},
};

use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Manager};

use crate::{pet_store::encode_base64, secrets};

const ELEVENLABS_BASE_URL: &str = "https://api.elevenlabs.io/v1";
const MAX_TTS_TEXT_CHARS: usize = 500;
const MAX_CACHE_FILES: usize = 50;
const MAX_CACHE_BYTES: u64 = 15 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsSettings {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub voice_id: String,
    #[serde(default)]
    pub model_id: String,
    #[serde(default)]
    pub use_audio_tags: bool,
}

fn default_true() -> bool {
    true
}

impl Default for TtsSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            muted: false,
            voice_id: String::new(),
            model_id: String::new(),
            use_audio_tags: false,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ElevenLabsVoiceInfo {
    pub voice_id: String,
    pub name: String,
    pub category: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ElevenLabsModelInfo {
    pub model_id: String,
    pub name: String,
    pub description: String,
    pub can_do_text_to_speech: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ElevenLabsSubscriptionInfo {
    pub tier: String,
    pub character_count: u64,
    pub character_limit: u64,
    pub remaining_characters: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ElevenLabsTestResult {
    pub ok: bool,
    pub message: String,
    pub subscription: Option<ElevenLabsSubscriptionInfo>,
    pub voices: Vec<ElevenLabsVoiceInfo>,
    pub models: Vec<ElevenLabsModelInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsCacheStats {
    pub file_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsSettingsPayload {
    pub settings: TtsSettings,
    pub has_elevenlabs_key: bool,
    pub cache_stats: TtsCacheStats,
    pub last_subscription: Option<ElevenLabsSubscriptionInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SynthesizeSpeechResult {
    /// "skipped" | "elevenlabs" | "elevenlabs_cache" | "fallback_webspeech" | "cancelled"
    pub mode: String,
    pub clean_text: String,
    pub audio_base64: Option<String>,
    pub mime_type: Option<String>,
    pub reason: Option<String>,
}

pub struct TtsRuntimeState {
    active_seq: AtomicU64,
    request_lock: tokio::sync::Mutex<()>,
    last_subscription: Mutex<Option<ElevenLabsSubscriptionInfo>>,
}

impl TtsRuntimeState {
    pub fn new() -> Self {
        Self {
            active_seq: AtomicU64::new(0),
            request_lock: tokio::sync::Mutex::new(()),
            last_subscription: Mutex::new(None),
        }
    }

    pub fn next_sequence(&self) -> u64 {
        self.active_seq.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn is_latest(&self, seq: u64) -> bool {
        self.active_seq.load(Ordering::SeqCst) == seq
    }

    pub fn invalidate_pending(&self) {
        self.active_seq.fetch_add(1, Ordering::SeqCst);
    }

    pub fn set_subscription(&self, sub: Option<ElevenLabsSubscriptionInfo>) {
        if let Ok(mut guard) = self.last_subscription.lock() {
            *guard = sub;
        }
    }

    pub fn get_subscription(&self) -> Option<ElevenLabsSubscriptionInfo> {
        self.last_subscription.lock().ok().and_then(|g| g.clone())
    }
}

fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Gagal membaca folder data aplikasi: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Gagal menyiapkan folder data: {e}"))?;
    Ok(dir)
}

fn tts_settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_dir(app)?.join("tts_settings.json"))
}

fn tts_cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app_data_dir(app)?.join("tts_cache");
    fs::create_dir_all(&dir).map_err(|e| format!("Gagal menyiapkan folder cache TTS: {e}"))?;
    Ok(dir)
}

pub fn sanitize_tts_settings(mut cfg: TtsSettings) -> TtsSettings {
    cfg.voice_id = cfg
        .voice_id
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(64)
        .collect();
    cfg.model_id = cfg
        .model_id
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-' || *c == '.')
        .take(64)
        .collect();
    cfg
}

pub fn load_tts_settings(app: &AppHandle) -> TtsSettings {
    let Ok(path) = tts_settings_path(app) else {
        return TtsSettings::default();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return TtsSettings::default();
    };
    let Ok(parsed) = serde_json::from_str::<TtsSettings>(&raw) else {
        return TtsSettings::default();
    };
    sanitize_tts_settings(parsed)
}

pub fn save_tts_settings(app: &AppHandle, settings: TtsSettings) -> Result<TtsSettings, String> {
    let clean = sanitize_tts_settings(settings);
    let path = tts_settings_path(app)?;
    let json = serde_json::to_string_pretty(&clean)
        .map_err(|e| format!("Gagal menyusun tts_settings.json: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Gagal menyimpan pengaturan suara: {e}"))?;
    Ok(clean)
}

/// Memotong semua tag kurung siku (tag emosi dan audio tag seperti `[cheerfully]`, `[laughs]`, `[senang]`)
/// agar tidak muncul literal di bubble atau dibaca mentah oleh Web Speech API.
pub fn strip_audio_and_emotion_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_bracket = false;
    let mut bracket_buf = String::new();

    for ch in raw.chars() {
        if ch == '[' && !in_bracket {
            in_bracket = true;
            bracket_buf.clear();
            continue;
        }
        if in_bracket {
            if ch == ']' {
                // Tag `[...]` valid dipotong bersih
                in_bracket = false;
                bracket_buf.clear();
            } else if ch == '\n' || bracket_buf.len() > 36 {
                // Bukan tag pendek; kembalikan teks asli
                in_bracket = false;
                out.push('[');
                out.push_str(&bracket_buf);
                out.push(ch);
                bracket_buf.clear();
            } else {
                bracket_buf.push(ch);
            }
            continue;
        }
        out.push(ch);
    }

    if in_bracket {
        out.push('[');
        out.push_str(&bracket_buf);
    }

    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn prepare_elevenlabs_text(clean_text: &str, emotion_tag: Option<&str>, use_audio_tags: bool) -> String {
    let clipped: String = clean_text.chars().take(MAX_TTS_TEXT_CHARS).collect();
    if !use_audio_tags {
        return clipped;
    }

    let prefix = match emotion_tag.unwrap_or("").trim().to_ascii_lowercase().as_str() {
        "senang" | "happy" => Some("[cheerfully]"),
        "kaget" | "surprised" => Some("[surprised]"),
        "ngantuk" | "sleep" => Some("[sleepily]"),
        "berpikir" | "thinking" => Some("[thoughtfully]"),
        "pengingat" | "reminder" => Some("[excited]"),
        _ => None,
    };

    match prefix {
        Some(tag) => format!("{tag} {clipped}"),
        None => clipped,
    }
}

fn fnv1a_cache_key(voice_id: &str, model_id: &str, tts_text: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in voice_id
        .as_bytes()
        .iter()
        .chain(b"|")
        .chain(model_id.as_bytes())
        .chain(b"|")
        .chain(tts_text.as_bytes())
    {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

pub fn get_cache_stats(app: &AppHandle) -> TtsCacheStats {
    let Ok(dir) = tts_cache_dir(app) else {
        return TtsCacheStats {
            file_count: 0,
            total_bytes: 0,
        };
    };
    let Ok(entries) = fs::read_dir(dir) else {
        return TtsCacheStats {
            file_count: 0,
            total_bytes: 0,
        };
    };

    let mut file_count = 0usize;
    let mut total_bytes = 0u64;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("mp3") {
            if let Ok(meta) = entry.metadata() {
                file_count += 1;
                total_bytes = total_bytes.saturating_add(meta.len());
            }
        }
    }

    TtsCacheStats {
        file_count,
        total_bytes,
    }
}

pub fn clear_tts_cache(app: &AppHandle) -> Result<TtsCacheStats, String> {
    let dir = tts_cache_dir(app)?;
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) == Some("mp3") {
                let _ = fs::remove_file(path);
            }
        }
    }
    Ok(get_cache_stats(app))
}

fn prune_tts_cache_if_needed(cache_dir: &PathBuf) {
    let Ok(entries) = fs::read_dir(cache_dir) else {
        return;
    };

    let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
    let mut total_bytes: u64 = 0;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("mp3") {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            let len = meta.len();
            let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            total_bytes = total_bytes.saturating_add(len);
            files.push((path, len, modified));
        }
    }

    if files.len() <= MAX_CACHE_FILES && total_bytes <= MAX_CACHE_BYTES {
        return;
    }

    files.sort_by_key(|(_, _, modified)| *modified);
    let mut remaining_count = files.len();
    for (path, len, _) in files {
        if remaining_count <= MAX_CACHE_FILES && total_bytes <= MAX_CACHE_BYTES {
            break;
        }
        if fs::remove_file(path).is_ok() {
            remaining_count = remaining_count.saturating_sub(1);
            total_bytes = total_bytes.saturating_sub(len);
        }
    }
}

fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("Gagal menyiapkan HTTP client ElevenLabs: {e}"))
}

#[derive(Debug, Deserialize)]
struct RawSubscription {
    #[serde(default)]
    tier: String,
    #[serde(default)]
    character_count: u64,
    #[serde(default)]
    character_limit: u64,
}

#[derive(Debug, Deserialize)]
struct RawVoicesResp {
    #[serde(default)]
    voices: Vec<RawVoice>,
}

#[derive(Debug, Deserialize)]
struct RawVoice {
    voice_id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    category: String,
}

#[derive(Debug, Deserialize)]
struct RawModel {
    model_id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    can_do_text_to_speech: bool,
}

fn friendly_elevenlabs_error(status: reqwest::StatusCode, body: &str) -> String {
    let lower = body.to_ascii_lowercase();
    match status.as_u16() {
        401 => "API key ElevenLabs tidak valid atau belum memiliki izin.".to_string(),
        402 => "Paket/kredit ElevenLabs tidak cukup untuk memakai suara ini (Free tier dibatasi untuk Voice Library).".to_string(),
        403 => {
            if lower.contains("voice") || lower.contains("library") || lower.contains("plan") {
                "Suara ini dibatasi oleh paket ElevenLabs kamu (mis. Voice Library pada paket Free).".to_string()
            } else {
                "Akses ke ElevenLabs API ditolak.".to_string()
            }
        }
        404 => "Voice ID atau Model ID tidak ditemukan di ElevenLabs (legacy default voices lama sudah tidak aktif).".to_string(),
        429 => "Rate limit atau kuota karakter ElevenLabs habis. Beralih ke suara browser lokal.".to_string(),
        500..=599 => "Server ElevenLabs sedang sibuk/gangguan sementara.".to_string(),
        _ => format!("Gagal menghubungi ElevenLabs API (status {}).", status.as_u16()),
    }
}

pub async fn test_elevenlabs_connection(
    tts_runtime: &TtsRuntimeState,
    override_key: Option<String>,
) -> Result<ElevenLabsTestResult, String> {
    let key = match override_key
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        Some(k) => k,
        None => secrets::get_api_key("elevenlabs")?
            .ok_or_else(|| "API key ElevenLabs belum diisi.".to_string())?,
    };

    let client = build_http_client()?;

    let sub_res = client
        .get(format!("{ELEVENLABS_BASE_URL}/user/subscription"))
        .header("xi-api-key", &key)
        .send()
        .await;
    let voices_res = client
        .get(format!("{ELEVENLABS_BASE_URL}/voices"))
        .header("xi-api-key", &key)
        .send()
        .await;
    let models_res = client
        .get(format!("{ELEVENLABS_BASE_URL}/models"))
        .header("xi-api-key", &key)
        .send()
        .await;

    let sub_resp = sub_res
        .map_err(|_| "Tidak bisa tersambung ke ElevenLabs. Cek koneksi internet kamu ya.".to_string())?;
    let voices_resp = voices_res
        .map_err(|_| "Tidak bisa mengambil daftar suara dari ElevenLabs.".to_string())?;
    let models_resp = models_res
        .map_err(|_| "Tidak bisa mengambil daftar model TTS dari ElevenLabs.".to_string())?;

    if !voices_resp.status().is_success() {
        let status = voices_resp.status();
        let body = voices_resp.text().await.unwrap_or_default();
        return Ok(ElevenLabsTestResult {
            ok: false,
            message: friendly_elevenlabs_error(status, &body),
            subscription: None,
            voices: Vec::new(),
            models: Vec::new(),
        });
    }

    let subscription = if sub_resp.status().is_success() {
        sub_resp.json::<RawSubscription>().await.ok().map(|s| {
            let remaining = s.character_limit.saturating_sub(s.character_count);
            ElevenLabsSubscriptionInfo {
                tier: s.tier,
                character_count: s.character_count,
                character_limit: s.character_limit,
                remaining_characters: remaining,
            }
        })
    } else {
        None
    };

    tts_runtime.set_subscription(subscription.clone());

    let parsed_voices: RawVoicesResp = voices_resp
        .json()
        .await
        .map_err(|_| "Gagal membaca daftar suara ElevenLabs.".to_string())?;

    let mut voices: Vec<ElevenLabsVoiceInfo> = parsed_voices
        .voices
        .into_iter()
        .map(|v| ElevenLabsVoiceInfo {
            voice_id: v.voice_id,
            name: v.name,
            category: v.category,
        })
        .collect();
    voices.sort_by(|a, b| a.name.cmp(&b.name));

    let models: Vec<ElevenLabsModelInfo> = if models_resp.status().is_success() {
        models_resp
            .json::<Vec<RawModel>>()
            .await
            .unwrap_or_default()
            .into_iter()
            .filter(|m| m.can_do_text_to_speech)
            .map(|m| ElevenLabsModelInfo {
                model_id: m.model_id,
                name: m.name,
                description: m.description.chars().take(120).collect(),
                can_do_text_to_speech: m.can_do_text_to_speech,
            })
            .collect()
    } else {
        Vec::new()
    };

    let msg = match &subscription {
        Some(s) => format!(
            "Terhubung ke ElevenLabs (paket {}). Tersedia {} suara, {} model TTS, sisa {}/{} karakter.",
            if s.tier.is_empty() { "aktif" } else { &s.tier },
            voices.len(),
            models.len(),
            s.remaining_characters,
            s.character_limit
        ),
        None => format!(
            "Terhubung ke ElevenLabs! Ditemukan {} suara dan {} model TTS.",
            voices.len(),
            models.len()
        ),
    };

    Ok(ElevenLabsTestResult {
        ok: true,
        message: msg,
        subscription,
        voices,
        models,
    })
}

pub async fn synthesize_speech_with_fallback(
    app: &AppHandle,
    tts_runtime: &TtsRuntimeState,
    raw_text: &str,
    emotion_tag: Option<&str>,
) -> Result<SynthesizeSpeechResult, String> {
    let seq = tts_runtime.next_sequence();
    let clean_text = strip_audio_and_emotion_tags(raw_text);
    if clean_text.is_empty() {
        return Ok(SynthesizeSpeechResult {
            mode: "skipped".to_string(),
            clean_text: String::new(),
            audio_base64: None,
            mime_type: None,
            reason: Some("Teks ucapan kosong.".to_string()),
        });
    }

    let cfg = load_tts_settings(app);
    if !cfg.enabled || cfg.muted {
        return Ok(SynthesizeSpeechResult {
            mode: "skipped".to_string(),
            clean_text,
            audio_base64: None,
            mime_type: None,
            reason: Some("Suara sedang dibisukan atau dinonaktifkan.".to_string()),
        });
    }

    let key = match secrets::get_api_key("elevenlabs") {
        Ok(Some(k)) => k,
        Ok(None) => {
            return Ok(SynthesizeSpeechResult {
                mode: "fallback_webspeech".to_string(),
                clean_text,
                audio_base64: None,
                mime_type: None,
                reason: Some("Key ElevenLabs kosong, memakai suara bawaan browser.".to_string()),
            });
        }
        Err(_) => {
            return Ok(SynthesizeSpeechResult {
                mode: "fallback_webspeech".to_string(),
                clean_text,
                audio_base64: None,
                mime_type: None,
                reason: Some("Keychain tidak terbaca, memakai suara bawaan browser.".to_string()),
            });
        }
    };

    if cfg.voice_id.is_empty() || cfg.model_id.is_empty() {
        return Ok(SynthesizeSpeechResult {
            mode: "fallback_webspeech".to_string(),
            clean_text,
            audio_base64: None,
            mime_type: None,
            reason: Some("Voice ID atau Model ID ElevenLabs belum dipilih, memakai suara bawaan.".to_string()),
        });
    }

    if let Some(sub) = tts_runtime.get_subscription() {
        if sub.character_limit > 0 && sub.remaining_characters == 0 {
            return Ok(SynthesizeSpeechResult {
                mode: "fallback_webspeech".to_string(),
                clean_text,
                audio_base64: None,
                mime_type: None,
                reason: Some("Kredit ElevenLabs habis, beralih ke suara bawaan browser.".to_string()),
            });
        }
    }

    let request_text = prepare_elevenlabs_text(&clean_text, emotion_tag, cfg.use_audio_tags);
    let cache_key = fnv1a_cache_key(&cfg.voice_id, &cfg.model_id, &request_text);
    let cache_dir = tts_cache_dir(app)?;
    let cache_file = cache_dir.join(format!("{cache_key}.mp3"));

    // 1. Cek cache MP3 lokal terlebih dahulu (0 kredit)
    if let Ok(cached_bytes) = fs::read(&cache_file) {
        if !cached_bytes.is_empty() {
            if !tts_runtime.is_latest(seq) {
                return Ok(SynthesizeSpeechResult {
                    mode: "cancelled".to_string(),
                    clean_text,
                    audio_base64: None,
                    mime_type: None,
                    reason: None,
                });
            }
            return Ok(SynthesizeSpeechResult {
                mode: "elevenlabs_cache".to_string(),
                clean_text,
                audio_base64: Some(encode_base64(&cached_bytes)),
                mime_type: Some("audio/mpeg".to_string()),
                reason: None,
            });
        }
    }

    // 2. Antrean tunggal: hanya 1 request aktif ke ElevenLabs pada satu waktu
    let _guard = tts_runtime.request_lock.lock().await;
    if !tts_runtime.is_latest(seq) {
        return Ok(SynthesizeSpeechResult {
            mode: "cancelled".to_string(),
            clean_text,
            audio_base64: None,
            mime_type: None,
            reason: None,
        });
    }

    // Cek ulang cache setelah giliran antrean masuk
    if let Ok(cached_bytes) = fs::read(&cache_file) {
        if !cached_bytes.is_empty() {
            return Ok(SynthesizeSpeechResult {
                mode: "elevenlabs_cache".to_string(),
                clean_text,
                audio_base64: Some(encode_base64(&cached_bytes)),
                mime_type: Some("audio/mpeg".to_string()),
                reason: None,
            });
        }
    }

    let client = match build_http_client() {
        Ok(c) => c,
        Err(msg) => {
            return Ok(SynthesizeSpeechResult {
                mode: "fallback_webspeech".to_string(),
                clean_text,
                audio_base64: None,
                mime_type: None,
                reason: Some(msg),
            });
        }
    };

    let url = format!(
        "{ELEVENLABS_BASE_URL}/text-to-speech/{}?output_format=mp3_44100_128",
        cfg.voice_id
    );
    let body = json!({
        "text": request_text,
        "model_id": cfg.model_id
    });

    let resp = match client
        .post(&url)
        .header("xi-api-key", &key)
        .json(&body)
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => {
            return Ok(SynthesizeSpeechResult {
                mode: "fallback_webspeech".to_string(),
                clean_text,
                audio_base64: None,
                mime_type: None,
                reason: Some("Offline atau gagal tersambung ke ElevenLabs, memakai suara bawaan.".to_string()),
            });
        }
    };

    if !tts_runtime.is_latest(seq) {
        return Ok(SynthesizeSpeechResult {
            mode: "cancelled".to_string(),
            clean_text,
            audio_base64: None,
            mime_type: None,
            reason: None,
        });
    }

    let status = resp.status();
    if !status.is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        let reason = friendly_elevenlabs_error(status, &err_body);
        if status.as_u16() == 402 || status.as_u16() == 429 {
            if let Some(mut sub) = tts_runtime.get_subscription() {
                sub.remaining_characters = 0;
                tts_runtime.set_subscription(Some(sub));
            }
        }
        return Ok(SynthesizeSpeechResult {
            mode: "fallback_webspeech".to_string(),
            clean_text,
            audio_base64: None,
            mime_type: None,
            reason: Some(reason),
        });
    }

    let audio_bytes = match resp.bytes().await {
        Ok(b) if !b.is_empty() => b.to_vec(),
        _ => {
            return Ok(SynthesizeSpeechResult {
                mode: "fallback_webspeech".to_string(),
                clean_text,
                audio_base64: None,
                mime_type: None,
                reason: Some("Audio ElevenLabs kosong, memakai suara bawaan.".to_string()),
            });
        }
    };

    if fs::write(&cache_file, &audio_bytes).is_ok() {
        prune_tts_cache_if_needed(&cache_dir);
    }

    if !tts_runtime.is_latest(seq) {
        return Ok(SynthesizeSpeechResult {
            mode: "cancelled".to_string(),
            clean_text,
            audio_base64: None,
            mime_type: None,
            reason: None,
        });
    }

    Ok(SynthesizeSpeechResult {
        mode: "elevenlabs".to_string(),
        clean_text,
        audio_base64: Some(encode_base64(&audio_bytes)),
        mime_type: Some("audio/mpeg".to_string()),
        reason: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_audio_and_emotion_tags_from_bubble_text() {
        let raw = "[senang] [cheerfully] Wah keren banget [laughs] hari ini!";
        assert_eq!(
            strip_audio_and_emotion_tags(raw),
            "Wah keren banget hari ini!"
        );

        let with_brackets = "[normal] Catatan [penting] disimpan [sighs].";
        assert_eq!(
            strip_audio_and_emotion_tags(with_brackets),
            "Catatan disimpan ."
        );
    }

    #[test]
    fn builds_cache_key_deterministically_and_injects_optional_audio_tag() {
        let k1 = fnv1a_cache_key("v1", "eleven_flash_v2_5", "Halo");
        let k2 = fnv1a_cache_key("v1", "eleven_flash_v2_5", "Halo");
        let k3 = fnv1a_cache_key("v2", "eleven_flash_v2_5", "Halo");
        assert_eq!(k1, k2);
        assert_ne!(k1, k3);

        assert_eq!(
            prepare_elevenlabs_text("Semangat ya!", Some("senang"), true),
            "[cheerfully] Semangat ya!"
        );
        assert_eq!(
            prepare_elevenlabs_text("Semangat ya!", Some("senang"), false),
            "Semangat ya!"
        );
    }
}
