use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use crate::{
    ai_config::{load_ai_settings, AiRuntimeState},
    local_tools::execute_whitelisted_tool,
    secrets,
};

const GEMINI_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeminiModelInfo {
    pub id: String,
    pub display_name: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeminiTestResult {
    pub ok: bool,
    pub message: String,
    pub models: Vec<GeminiModelInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatReplyPayload {
    pub reply_text: String,
    pub emotion_tag: String,
    pub pet_state: String,
    pub tool_actions: Vec<String>,
    pub remaining_quota: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedEmotionReply {
    pub clean_text: String,
    pub emotion_tag: String,
    pub pet_state: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModelsApiResponse {
    #[serde(default)]
    models: Vec<RawModelEntry>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawModelEntry {
    name: String,
    #[serde(default)]
    display_name: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    supported_generation_methods: Vec<String>,
}

pub fn parse_and_strip_emotion_tags(raw: &str) -> ParsedEmotionReply {
    const TAG_MAP: [(&str, &str, &str); 6] = [
        ("[senang]", "senang", "happy"),
        ("[kaget]", "kaget", "surprised"),
        ("[ngantuk]", "ngantuk", "sleep"),
        ("[berpikir]", "berpikir", "thinking"),
        ("[pengingat]", "pengingat", "reminder"),
        ("[normal]", "normal", "idle"),
    ];

    let mut matched_tag = "normal".to_string();
    let mut matched_state = "idle".to_string();
    let mut result = String::with_capacity(raw.len());
    let mut idx = 0;

    while idx < raw.len() {
        let rest = &raw[idx..];
        let lower_rest = rest.to_ascii_lowercase();
        let mut found: Option<(usize, &str, &str)> = None;
        for (pattern, tag_name, state_name) in TAG_MAP {
            if lower_rest.starts_with(pattern) {
                found = Some((pattern.len(), tag_name, state_name));
                break;
            }
        }

        if let Some((pat_len, tag_name, state_name)) = found {
            matched_tag = tag_name.to_string();
            matched_state = state_name.to_string();
            idx += pat_len;
            continue;
        }

        if let Some(ch) = rest.chars().next() {
            result.push(ch);
            idx += ch.len_utf8();
        } else {
            break;
        }
    }

    // Rapikan spasi berlebih, markdown ringan, dan audio tag kurung siku tersisa
    let stripped_md = result.replace("**", "").replace("__", "").replace('`', "");
    let clean_text = crate::tts::strip_audio_and_emotion_tags(&stripped_md);

    ParsedEmotionReply {
        clean_text,
        emotion_tag: matched_tag,
        pet_state: matched_state,
    }
}

fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("Gagal menyiapkan HTTP client: {e}"))
}

fn friendly_http_error(status: reqwest::StatusCode, body: &str) -> String {
    match status.as_u16() {
        400 => {
            if body.to_ascii_lowercase().contains("api key") {
                "API key Gemini tidak valid. Periksa kembali di Pengaturan.".to_string()
            } else {
                "Permintaan ke Gemini ditolak (periksa Model ID atau format input).".to_string()
            }
        }
        401 | 403 => "API key Gemini ditolak atau belum memiliki izin.".to_string(),
        404 => "Model ID tidak ditemukan di Gemini API. Muat daftar model di Pengaturan.".to_string(),
        429 => "Kuota atau rate limit Gemini API sedang habis. Coba lagi nanti.".to_string(),
        500..=599 => "Server Google Gemini sedang mengalami gangguan sementara.".to_string(),
        _ => format!("Gagal menghubungi Gemini API (status {}).", status.as_u16()),
    }
}

pub async fn test_gemini_connection(override_key: Option<String>) -> Result<GeminiTestResult, String> {
    let key = match override_key
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        Some(k) => k,
        None => secrets::get_api_key("gemini")?
            .ok_or_else(|| "API key Gemini belum diisi.".to_string())?,
    };

    let client = build_http_client()?;
    let url = format!("{GEMINI_BASE_URL}/models");
    let resp = client
        .get(&url)
        .header("x-goog-api-key", &key)
        .send()
        .await
        .map_err(|_| "Tidak bisa tersambung ke Gemini API. Cek koneksi internet kamu ya.".to_string())?;

    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Ok(GeminiTestResult {
            ok: false,
            message: friendly_http_error(status, &body),
            models: Vec::new(),
        });
    }

    let parsed: ModelsApiResponse = resp
        .json()
        .await
        .map_err(|_| "Gagal membaca daftar model dari respons Gemini.".to_string())?;

    let mut models: Vec<GeminiModelInfo> = parsed
        .models
        .into_iter()
        .filter(|m| {
            m.supported_generation_methods
                .iter()
                .any(|method| method == "generateContent")
        })
        .map(|m| GeminiModelInfo {
            id: m.name.trim_start_matches("models/").to_string(),
            display_name: m.display_name,
            description: m.description.chars().take(120).collect(),
        })
        .collect();

    models.sort_by(|a, b| a.id.cmp(&b.id));

    let count = models.len();
    Ok(GeminiTestResult {
        ok: true,
        message: format!("Koneksi berhasil! Ditemukan {count} model aktif yang mendukung chat."),
        models,
    })
}

fn whitelisted_tools_declaration() -> Value {
    json!([{
        "functionDeclarations": [
            {
                "name": "set_timer",
                "description": "Menyetel timer mundur lokal di perangkat pengguna.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "duration_seconds": {
                            "type": "INTEGER",
                            "description": "Durasi timer dalam detik (1 sampai 86400)."
                        },
                        "label": {
                            "type": "STRING",
                            "description": "Label singkat pengingat timer."
                        }
                    },
                    "required": ["duration_seconds"]
                }
            },
            {
                "name": "set_alarm",
                "description": "Menyetel alarm lokal pada jam tertentu format 24 jam HH:MM.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "time_hhmm": {
                            "type": "STRING",
                            "description": "Jam alarm dalam format 24 jam HH:MM, misalnya 19:30."
                        },
                        "label": {
                            "type": "STRING",
                            "description": "Label singkat pengingat alarm."
                        }
                    },
                    "required": ["time_hhmm"]
                }
            },
            {
                "name": "add_note",
                "description": "Menyimpan catatan singkat ke daftar catatan lokal pengguna.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "content": {
                            "type": "STRING",
                            "description": "Isi catatan singkat (maksimal 300 karakter)."
                        }
                    },
                    "required": ["content"]
                }
            },
            {
                "name": "change_pet_state",
                "description": "Mengubah ekspresi atau status visual karakter pet di layar.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "state": {
                            "type": "STRING",
                            "enum": ["idle", "happy", "surprised", "sleep", "thinking", "reminder", "talking", "walk"],
                            "description": "Status visual pet yang diinginkan."
                        }
                    },
                    "required": ["state"]
                }
            }
        ]
    }])
}

pub async fn send_chat_to_gemini(
    app: &AppHandle,
    ai_runtime: &AiRuntimeState,
    user_message: &str,
) -> Result<ChatReplyPayload, String> {
    let clean_msg: String = user_message.trim().chars().take(800).collect();
    if clean_msg.is_empty() {
        return Err("Pesan tidak boleh kosong.".to_string());
    }

    let api_key = secrets::get_api_key("gemini")?
        .ok_or_else(|| "API key Gemini belum diisi. Buka Galeri Pet & Pengaturan dulu ya.".to_string())?;

    let cfg = load_ai_settings(app);
    if cfg.model_id.is_empty() {
        return Err("Model ID Gemini belum dipilih. Buka Pengaturan -> Kunci API & AI lalu muat/isi Model ID dulu ya.".to_string());
    }

    let remaining_quota = ai_runtime.try_consume_quota(cfg.rate_limit_per_hour)?;

    let system_text = format!(
        "{} Awali balasan dengan tepat satu tag emosi di antara [senang], [kaget], [ngantuk], [berpikir], [pengingat], atau [normal]. Jawab singkat 1-2 kalimat bahasa Indonesia santai tanpa markdown atau emoji.",
        cfg.system_prompt
    );

    let mut contents: Vec<Value> = ai_runtime
        .get_sliding_history(cfg.history_window)
        .into_iter()
        .map(|turn| {
            json!({
                "role": turn.role,
                "parts": [{ "text": turn.text }]
            })
        })
        .collect();

    contents.push(json!({
        "role": "user",
        "parts": [{ "text": clean_msg }]
    }));

    let client = build_http_client()?;
    let url = format!("{GEMINI_BASE_URL}/models/{}:generateContent", cfg.model_id);
    let tools = whitelisted_tools_declaration();

    let mut tool_actions: Vec<String> = Vec::new();
    let mut explicit_pet_state: Option<String> = None;
    let mut final_raw_text: Option<String> = None;

    for _round in 0..4 {
        let payload = json!({
            "systemInstruction": {
                "parts": [{ "text": system_text }]
            },
            "contents": contents,
            "tools": tools
        });

        let resp = client
            .post(&url)
            .header("x-goog-api-key", &api_key)
            .json(&payload)
            .send()
            .await
            .map_err(|_| "Lagi nggak bisa nyambung ke Gemini nih. Cek koneksi internet kamu ya.".to_string())?;

        let status = resp.status();
        if !status.is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(friendly_http_error(status, &body));
        }

        let body: Value = resp
            .json()
            .await
            .map_err(|_| "Respons Gemini tidak bisa dibaca.".to_string())?;

        let Some(candidate_content) = body
            .get("candidates")
            .and_then(|c| c.as_array())
            .and_then(|arr| arr.first())
            .and_then(|first| first.get("content"))
            .cloned()
        else {
            return Err("Gemini tidak mengembalikan jawaban.".to_string());
        };

        let parts = candidate_content
            .get("parts")
            .and_then(|p| p.as_array())
            .cloned()
            .unwrap_or_default();

        let mut function_calls: Vec<(String, Value)> = Vec::new();
        let mut text_chunks: Vec<String> = Vec::new();

        for part in &parts {
            if let Some(fc) = part.get("functionCall") {
                if let Some(name) = fc.get("name").and_then(|n| n.as_str()) {
                    let args = fc.get("args").cloned().unwrap_or_else(|| json!({}));
                    function_calls.push((name.to_string(), args));
                }
            }
            if let Some(t) = part.get("text").and_then(|v| v.as_str()) {
                if !t.trim().is_empty() {
                    text_chunks.push(t.to_string());
                }
            }
        }

        if function_calls.is_empty() {
            final_raw_text = Some(text_chunks.join(" "));
            break;
        }

        // Pertahankan turn model verbatim agar signature/id Gemini tetap utuh
        contents.push(candidate_content);

        let mut response_parts: Vec<Value> = Vec::new();
        for (fn_name, fn_args) in function_calls {
            let tool_result = match execute_whitelisted_tool(app, &fn_name, &fn_args) {
                Ok(val) => {
                    if fn_name == "change_pet_state" {
                        if let Some(st) = val.get("appliedState").and_then(|v| v.as_str()) {
                            explicit_pet_state = Some(st.to_string());
                        }
                    }
                    tool_actions.push(fn_name.clone());
                    json!({ "output": val })
                }
                Err(err_msg) => json!({ "error": err_msg }),
            };

            response_parts.push(json!({
                "functionResponse": {
                    "name": fn_name,
                    "response": tool_result
                }
            }));
        }

        contents.push(json!({
            "role": "user",
            "parts": response_parts
        }));
    }

    let raw_reply = final_raw_text
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "[senang] Siap, sudah aku bantu proses ya!".to_string());

    let parsed = parse_and_strip_emotion_tags(&raw_reply);
    let reply_text = if parsed.clean_text.is_empty() {
        "Oke, siap!".to_string()
    } else {
        parsed.clean_text
    };

    ai_runtime.append_turns(&clean_msg, &reply_text, cfg.history_window);

    let applied_state = explicit_pet_state.unwrap_or_else(|| parsed.pet_state.clone());
    if applied_state != "idle" {
        let _ = app.emit("pet://ai-state-override", &applied_state);
    }

    Ok(ChatReplyPayload {
        reply_text,
        emotion_tag: parsed.emotion_tag,
        pet_state: applied_state,
        tool_actions,
        remaining_quota,
    })
}

#[derive(Debug, Clone)]
pub struct ProactiveGeminiResult {
    pub is_silent: bool,
    pub reply_text: String,
    pub emotion_tag: String,
    pub pet_state: String,
}

pub fn is_silent_proactive_reply(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return true;
    }
    let upper = trimmed.to_ascii_uppercase();
    upper.contains("[DIAM]") || upper == "DIAM"
}

pub async fn analyze_proactive_snapshots(
    app: &AppHandle,
    ai_runtime: &AiRuntimeState,
    images_jpeg_base64: Vec<String>,
    used_screen: bool,
    used_camera: bool,
) -> Result<ProactiveGeminiResult, String> {
    let api_key = secrets::get_api_key("gemini")?
        .ok_or_else(|| "API key Gemini belum diisi.".to_string())?;
    let cfg = load_ai_settings(app);
    if cfg.model_id.is_empty() {
        return Err("Model ID Gemini belum diisi.".to_string());
    }

    let _remaining = ai_runtime.try_consume_quota(cfg.rate_limit_per_hour)?;

    let source_desc = match (used_screen, used_camera) {
        (true, true) => "snapshot layar dan kamera",
        (true, false) => "snapshot layar",
        (false, true) => "snapshot kamera",
        (false, false) => "snapshot",
    };

    let system_text = format!(
        "{} Kamu sedang melakukan cek proaktif singkat dari {}. Jika tidak ada hal penting, menarik, atau perlu diperhatikan (misalnya pengguna sedang bekerja normal atau suasana biasa saja), balas HANYA dengan tepat kata [DIAM]. Jika memang ada komentar singkat yang ramah dan bermanfaat (1-2 kalimat bahasa Indonesia santai tanpa markdown/emoji), awali dengan tepat satu tag emosi [senang], [kaget], [ngantuk], [berpikir], [pengingat], atau [normal].",
        cfg.system_prompt, source_desc
    );

    let mut parts: Vec<Value> = vec![json!({
        "text": "Perhatikan snapshot ini sebentar. Kalau biasa saja dan tidak perlu menyela pengguna, balas tepat [DIAM]. Kalau ada komentar ringan yang hangat atau pengingat singkat, beri 1-2 kalimat."
    })];

    for b64 in images_jpeg_base64 {
        parts.push(json!({
            "inlineData": {
                "mimeType": "image/jpeg",
                "data": b64
            }
        }));
    }

    let payload = json!({
        "systemInstruction": {
            "parts": [{ "text": system_text }]
        },
        "contents": [{
            "role": "user",
            "parts": parts
        }]
    });

    let client = build_http_client()?;
    let url = format!("{GEMINI_BASE_URL}/models/{}:generateContent", cfg.model_id);
    let resp = client
        .post(&url)
        .header("x-goog-api-key", &api_key)
        .json(&payload)
        .send()
        .await
        .map_err(|_| "Tidak bisa menghubungi Gemini saat cek proaktif.".to_string())?;

    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(friendly_http_error(status, &body));
    }

    let body: Value = resp
        .json()
        .await
        .map_err(|_| "Respons proaktif Gemini tidak bisa dibaca.".to_string())?;

    let raw_text = body
        .get("candidates")
        .and_then(|c| c.as_array())
        .and_then(|arr| arr.first())
        .and_then(|first| first.get("content"))
        .and_then(|c| c.get("parts"))
        .and_then(|p| p.as_array())
        .map(|parts| {
            parts
                .iter()
                .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                .collect::<Vec<_>>()
                .join(" ")
        })
        .unwrap_or_default();

    if is_silent_proactive_reply(&raw_text) {
        return Ok(ProactiveGeminiResult {
            is_silent: true,
            reply_text: String::new(),
            emotion_tag: "normal".to_string(),
            pet_state: "idle".to_string(),
        });
    }

    let parsed = parse_and_strip_emotion_tags(&raw_text);
    if parsed.clean_text.is_empty() {
        return Ok(ProactiveGeminiResult {
            is_silent: true,
            reply_text: String::new(),
            emotion_tag: "normal".to_string(),
            pet_state: "idle".to_string(),
        });
    }

    Ok(ProactiveGeminiResult {
        is_silent: false,
        reply_text: parsed.clean_text,
        emotion_tag: parsed.emotion_tag,
        pet_state: parsed.pet_state,
    })
}

pub fn normalize_audio_mime_type(raw: &str) -> Result<&'static str, String> {
    let base = raw
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    match base.as_str() {
        "audio/webm" | "video/webm" => Ok("audio/webm"),
        "audio/ogg" => Ok("audio/ogg"),
        "audio/wav" | "audio/x-wav" | "audio/wave" => Ok("audio/wav"),
        "audio/mp4" | "audio/m4a" | "audio/x-m4a" => Ok("audio/mp4"),
        "audio/mpeg" | "audio/mp3" => Ok("audio/mpeg"),
        _ => Err("Format audio mikrofon tidak didukung oleh Gemini API.".to_string()),
    }
}

pub async fn send_voice_chat_to_gemini(
    app: &AppHandle,
    ai_runtime: &AiRuntimeState,
    audio_base64: String,
    mime_type: &str,
) -> Result<ChatReplyPayload, String> {
    let clean_b64 = audio_base64.trim();
    if clean_b64.is_empty() {
        return Err("Rekaman suara kosong. Coba bicara lagi ya.".to_string());
    }
    if clean_b64.len() > 6_500_000 {
        return Err("Rekaman suara terlalu panjang. Coba bicara lebih singkat ya.".to_string());
    }

    let normalized_mime = normalize_audio_mime_type(mime_type)?;

    let api_key = secrets::get_api_key("gemini")?
        .ok_or_else(|| "API key Gemini belum diisi. Buka Pengaturan dulu ya.".to_string())?;

    let cfg = load_ai_settings(app);
    if cfg.model_id.is_empty() {
        return Err(
            "Model ID Gemini belum dipilih. Buka Pengaturan -> Kunci API & AI lalu muat Model ID dulu ya."
                .to_string(),
        );
    }

    let remaining_quota = ai_runtime.try_consume_quota(cfg.rate_limit_per_hour)?;

    let system_text = format!(
        "{} Pengguna baru saja berbicara langsung lewat mikrofon. Dengarkan baik-baik dan jawab langsung dengan natural (1-2 kalimat bahasa Indonesia santai tanpa markdown atau emoji). Awali balasan dengan tepat satu tag emosi di antara [senang], [kaget], [ngantuk], [berpikir], [pengingat], atau [normal]. Jika pengguna meminta timer, alarm, catatan, atau ganti ekspresi, panggil fungsi lokal yang sesuai.",
        cfg.system_prompt
    );

    let mut contents: Vec<Value> = ai_runtime
        .get_sliding_history(cfg.history_window)
        .into_iter()
        .map(|turn| {
            json!({
                "role": turn.role,
                "parts": [{ "text": turn.text }]
            })
        })
        .collect();

    contents.push(json!({
        "role": "user",
        "parts": [
            { "text": "Dengarkan pesan suara ini lalu balas langsung ke pengguna." },
            {
                "inlineData": {
                    "mimeType": normalized_mime,
                    "data": clean_b64
                }
            }
        ]
    }));

    let client = build_http_client()?;
    let url = format!("{GEMINI_BASE_URL}/models/{}:generateContent", cfg.model_id);
    let tools = whitelisted_tools_declaration();

    let mut tool_actions: Vec<String> = Vec::new();
    let mut explicit_pet_state: Option<String> = None;
    let mut final_raw_text: Option<String> = None;

    for _round in 0..4 {
        let payload = json!({
            "systemInstruction": {
                "parts": [{ "text": system_text }]
            },
            "contents": contents,
            "tools": tools
        });

        let resp = client
            .post(&url)
            .header("x-goog-api-key", &api_key)
            .json(&payload)
            .send()
            .await
            .map_err(|_| "Lagi nggak bisa nyambung ke Gemini nih. Cek koneksi internet kamu ya.".to_string())?;

        let status = resp.status();
        if !status.is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(friendly_http_error(status, &body));
        }

        let body: Value = resp
            .json()
            .await
            .map_err(|_| "Respons Gemini tidak bisa dibaca.".to_string())?;

        let Some(candidate_content) = body
            .get("candidates")
            .and_then(|c| c.as_array())
            .and_then(|arr| arr.first())
            .and_then(|first| first.get("content"))
            .cloned()
        else {
            return Err("Gemini tidak mengembalikan jawaban.".to_string());
        };

        let parts = candidate_content
            .get("parts")
            .and_then(|p| p.as_array())
            .cloned()
            .unwrap_or_default();

        let mut function_calls: Vec<(String, Value)> = Vec::new();
        let mut text_chunks: Vec<String> = Vec::new();

        for part in &parts {
            if let Some(fc) = part.get("functionCall") {
                if let Some(name) = fc.get("name").and_then(|n| n.as_str()) {
                    let args = fc.get("args").cloned().unwrap_or_else(|| json!({}));
                    function_calls.push((name.to_string(), args));
                }
            }
            if let Some(t) = part.get("text").and_then(|v| v.as_str()) {
                if !t.trim().is_empty() {
                    text_chunks.push(t.to_string());
                }
            }
        }

        if function_calls.is_empty() {
            final_raw_text = Some(text_chunks.join(" "));
            break;
        }

        contents.push(candidate_content);

        let mut response_parts: Vec<Value> = Vec::new();
        for (fn_name, fn_args) in function_calls {
            let tool_result = match execute_whitelisted_tool(app, &fn_name, &fn_args) {
                Ok(val) => {
                    if fn_name == "change_pet_state" {
                        if let Some(st) = val.get("appliedState").and_then(|v| v.as_str()) {
                            explicit_pet_state = Some(st.to_string());
                        }
                    }
                    tool_actions.push(fn_name.clone());
                    json!({ "output": val })
                }
                Err(err_msg) => json!({ "error": err_msg }),
            };

            response_parts.push(json!({
                "functionResponse": {
                    "name": fn_name,
                    "response": tool_result
                }
            }));
        }

        contents.push(json!({
            "role": "user",
            "parts": response_parts
        }));
    }

    let raw_reply = final_raw_text
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "[senang] Siap, aku dengar kok!".to_string());

    let parsed = parse_and_strip_emotion_tags(&raw_reply);
    let reply_text = if parsed.clean_text.is_empty() {
        "Siap, aku dengar kok!".to_string()
    } else {
        parsed.clean_text
    };

    ai_runtime.append_turns("[Pesan suara pengguna]", &reply_text, cfg.history_window);

    let applied_state = explicit_pet_state.unwrap_or_else(|| parsed.pet_state.clone());
    if applied_state != "idle" {
        let _ = app.emit("pet://ai-state-override", &applied_state);
    }

    Ok(ChatReplyPayload {
        reply_text,
        emotion_tag: parsed.emotion_tag,
        pet_state: applied_state,
        tool_actions,
        remaining_quota,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_voice_mime_types_cleanly() {
        assert_eq!(
            normalize_audio_mime_type("audio/webm;codecs=opus").unwrap(),
            "audio/webm"
        );
        assert_eq!(normalize_audio_mime_type("audio/ogg").unwrap(), "audio/ogg");
        assert_eq!(normalize_audio_mime_type("audio/wav").unwrap(), "audio/wav");
        assert!(normalize_audio_mime_type("application/octet-stream").is_err());
    }

    #[test]
    fn detects_diam_silent_reply_accurately() {
        assert!(is_silent_proactive_reply("[DIAM]"));
        assert!(is_silent_proactive_reply("  [diam]  "));
        assert!(is_silent_proactive_reply("[normal] [DIAM]"));
        assert!(is_silent_proactive_reply("   "));
        assert!(!is_silent_proactive_reply("[senang] Semangat ngerjain tugasnya ya!"));
    }

    #[test]
    fn parses_emotion_tags_and_strips_them_cleanly() {
        let a = parse_and_strip_emotion_tags("[senang] Wah **hebat** banget kamu hari ini!");
        assert_eq!(a.emotion_tag, "senang");
        assert_eq!(a.pet_state, "happy");
        assert_eq!(a.clean_text, "Wah hebat banget kamu hari ini!");

        let b = parse_and_strip_emotion_tags("[KAGET] Eh, ada apa tuh?");
        assert_eq!(b.emotion_tag, "kaget");
        assert_eq!(b.pet_state, "surprised");
        assert_eq!(b.clean_text, "Eh, ada apa tuh?");

        let c = parse_and_strip_emotion_tags("[ngantuk] Hoamm, jangan lupa istirahat.");
        assert_eq!(c.emotion_tag, "ngantuk");
        assert_eq!(c.pet_state, "sleep");
        assert_eq!(c.clean_text, "Hoamm, jangan lupa istirahat.");

        let d = parse_and_strip_emotion_tags("[berpikir] Sebentar ya [pengingat] waktunya minum air.");
        assert_eq!(d.emotion_tag, "pengingat");
        assert_eq!(d.pet_state, "reminder");
        assert_eq!(d.clean_text, "Sebentar ya waktunya minum air.");

        let e = parse_and_strip_emotion_tags("[normal] Halo, ada yang bisa dibantu?");
        assert_eq!(e.emotion_tag, "normal");
        assert_eq!(e.pet_state, "idle");
        assert_eq!(e.clean_text, "Halo, ada yang bisa dibantu?");
    }
}
