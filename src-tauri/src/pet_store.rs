use std::{
    collections::HashMap,
    fs::{self, File},
    io::{Read, Write},
    path::{Component, Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

pub const BUILTIN_PET_ID: &str = "builtin-cat";

pub const PET_SLOTS: [&str; 9] = [
    "idle",
    "walking",
    "talking",
    "thinking",
    "happy",
    "surprised",
    "dragged",
    "sleep",
    "reminder",
];

const MAX_IMAGE_BYTES: usize = 5 * 1024 * 1024;
const MAX_JSON_BYTES: usize = 256 * 1024;
const MAX_ZIP_FILE_BYTES: u64 = 25 * 1024 * 1024;
const MAX_ZIP_ENTRIES: usize = 24;
const MAX_ZIP_TOTAL_UNCOMPRESSED: usize = 30 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetManifest {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub created_at: u64,
    #[serde(default)]
    pub updated_at: u64,
    #[serde(default)]
    pub slots: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ActivePetConfig {
    active_pet_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetSummary {
    pub id: String,
    pub name: String,
    pub author: String,
    pub is_builtin: bool,
    pub is_active: bool,
    pub filled_slots: Vec<String>,
    pub slot_count: usize,
    pub idle_data_url: Option<String>,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivePetPayload {
    pub id: String,
    pub name: String,
    pub is_builtin: bool,
    pub slots: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetDetailPayload {
    pub id: String,
    pub name: String,
    pub author: String,
    pub is_builtin: bool,
    pub is_active: bool,
    pub slots: HashMap<String, String>,
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn app_data_root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Gagal membaca direktori data aplikasi: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Gagal menyiapkan folder data: {e}"))?;
    Ok(dir)
}

fn pets_root_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app_data_root(app)?.join("pets");
    fs::create_dir_all(&dir).map_err(|e| format!("Gagal menyiapkan folder koleksi pet: {e}"))?;
    Ok(dir)
}

fn active_config_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_root(app)?.join("active_pet.json"))
}

fn sanitize_pet_id(raw: &str) -> Result<String, String> {
    let cleaned: String = raw
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('-').to_string();
    if trimmed.len() < 2 || trimmed.len() > 48 || trimmed == BUILTIN_PET_ID {
        return Err("ID pet tidak valid".to_string());
    }
    Ok(trimmed)
}

fn generate_unique_pet_id(pets_dir: &Path, name: &str) -> String {
    let slug: String = name
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .split('-')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-");

    let base = if slug.is_empty() {
        "pet".to_string()
    } else {
        slug.chars().take(24).collect()
    };

    let stamp = now_millis() % 1_000_000;
    let mut candidate = format!("{base}-{stamp}");
    let mut counter = 1u32;
    while candidate == BUILTIN_PET_ID || pets_dir.join(&candidate).exists() {
        candidate = format!("{base}-{stamp}-{counter}");
        counter += 1;
    }
    candidate
}

fn is_valid_slot(slot: &str) -> bool {
    PET_SLOTS.contains(&slot)
}

fn detect_image_format(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.len() >= 8 && &bytes[..8] == b"\x89PNG\r\n\x1a\n" {
        return Some(("png", "image/png"));
    }
    if bytes.len() >= 6 && (&bytes[..6] == b"GIF87a" || &bytes[..6] == b"GIF89a") {
        return Some(("gif", "image/gif"));
    }
    if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(("webp", "image/webp"));
    }
    None
}

fn validate_image_bytes(bytes: &[u8], ext_hint: Option<&str>) -> Result<(&'static str, &'static str), String> {
    if bytes.is_empty() {
        return Err("File gambar kosong.".to_string());
    }
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("Ukuran gambar melebihi batas maksimal 5 MB.".to_string());
    }

    let Some((detected_ext, mime)) = detect_image_format(bytes) else {
        return Err("Format gambar tidak valid. Gunakan file PNG, GIF, atau WebP asli.".to_string());
    };

    if let Some(hint) = ext_hint {
        let h = hint.trim().trim_start_matches('.').to_ascii_lowercase();
        if !h.is_empty() && !matches!(h.as_str(), "png" | "gif" | "webp") {
            return Err("Ekstensi file harus .png, .gif, atau .webp.".to_string());
        }
    }

    Ok((detected_ext, mime))
}

pub(crate) fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;

        out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 0x3f) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn to_data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", encode_base64(bytes))
}

fn validate_relative_asset_path(rel: &str) -> Result<PathBuf, String> {
    let trimmed = rel.trim().replace('\\', "/");
    if trimmed.is_empty() || trimmed.starts_with('/') {
        return Err("Path aset di dalam pet.json tidak valid.".to_string());
    }
    let path = Path::new(&trimmed);
    let mut clean = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            _ => return Err("Path aset tidak boleh mengandung traversal atau path absolut.".to_string()),
        }
    }
    if clean.as_os_str().is_empty() {
        return Err("Path aset kosong.".to_string());
    }
    Ok(clean)
}

fn read_manifest(pet_dir: &Path) -> Result<PetManifest, String> {
    let manifest_path = pet_dir.join("pet.json");
    let raw = fs::read_to_string(&manifest_path)
        .map_err(|_| "Manifest pet.json tidak ditemukan atau tidak bisa dibaca.".to_string())?;
    let manifest: PetManifest = serde_json::from_str(&raw)
        .map_err(|_| "Format pet.json tidak valid.".to_string())?;
    Ok(manifest)
}

fn write_manifest(pet_dir: &Path, manifest: &PetManifest) -> Result<(), String> {
    let manifest_path = pet_dir.join("pet.json");
    let json = serde_json::to_string_pretty(manifest)
        .map_err(|e| format!("Gagal menyerialisasi pet.json: {e}"))?;
    fs::write(manifest_path, json).map_err(|e| format!("Gagal menyimpan pet.json: {e}"))
}

fn read_slot_data_url(pet_dir: &Path, rel_path: &str) -> Option<String> {
    let clean_rel = validate_relative_asset_path(rel_path).ok()?;
    let full = pet_dir.join(clean_rel);
    let meta = fs::metadata(&full).ok()?;
    if meta.len() as usize > MAX_IMAGE_BYTES {
        return None;
    }
    let bytes = fs::read(full).ok()?;
    let (_, mime) = detect_image_format(&bytes)?;
    Some(to_data_url(mime, &bytes))
}

pub fn get_active_pet_id(app: &AppHandle) -> String {
    let Ok(cfg_path) = active_config_path(app) else {
        return BUILTIN_PET_ID.to_string();
    };
    let Ok(raw) = fs::read_to_string(cfg_path) else {
        return BUILTIN_PET_ID.to_string();
    };
    let Ok(cfg) = serde_json::from_str::<ActivePetConfig>(&raw) else {
        return BUILTIN_PET_ID.to_string();
    };
    if cfg.active_pet_id == BUILTIN_PET_ID {
        return BUILTIN_PET_ID.to_string();
    }
    let Ok(clean_id) = sanitize_pet_id(&cfg.active_pet_id) else {
        return BUILTIN_PET_ID.to_string();
    };
    let Ok(pets_dir) = pets_root_dir(app) else {
        return BUILTIN_PET_ID.to_string();
    };
    let pet_dir = pets_dir.join(&clean_id);
    if pet_dir.join("pet.json").exists() {
        clean_id
    } else {
        BUILTIN_PET_ID.to_string()
    }
}

pub fn set_active_pet_id(app: &AppHandle, pet_id: &str) -> Result<String, String> {
    let target_id = if pet_id == BUILTIN_PET_ID {
        BUILTIN_PET_ID.to_string()
    } else {
        let clean = sanitize_pet_id(pet_id)?;
        let pet_dir = pets_root_dir(app)?.join(&clean);
        let manifest = read_manifest(&pet_dir)?;
        let Some(idle_rel) = manifest.slots.get("idle") else {
            return Err("Pet ini tidak memiliki slot wajib 'idle'.".to_string());
        };
        if read_slot_data_url(&pet_dir, idle_rel).is_none() {
            return Err("Gambar slot 'idle' hilang atau rusak.".to_string());
        }
        clean
    };

    let cfg = ActivePetConfig {
        active_pet_id: target_id.clone(),
    };
    let json = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?;
    fs::write(active_config_path(app)?, json)
        .map_err(|e| format!("Gagal menyimpan pet aktif: {e}"))?;
    Ok(target_id)
}

pub fn get_active_pet_payload(app: &AppHandle) -> ActivePetPayload {
    let active_id = get_active_pet_id(app);
    if active_id == BUILTIN_PET_ID {
        return ActivePetPayload {
            id: BUILTIN_PET_ID.to_string(),
            name: "Kucing Mungil (Bawaan)".to_string(),
            is_builtin: true,
            slots: HashMap::new(),
        };
    }

    if let Ok(pets_dir) = pets_root_dir(app) {
        let pet_dir = pets_dir.join(&active_id);
        if let Ok(manifest) = read_manifest(&pet_dir) {
            let mut slot_urls = HashMap::new();
            for slot_name in PET_SLOTS {
                if let Some(rel) = manifest.slots.get(slot_name) {
                    if let Some(url) = read_slot_data_url(&pet_dir, rel) {
                        slot_urls.insert(slot_name.to_string(), url);
                    }
                }
            }
            if slot_urls.contains_key("idle") {
                return ActivePetPayload {
                    id: active_id,
                    name: manifest.name,
                    is_builtin: false,
                    slots: slot_urls,
                };
            }
        }
    }

    // Fallback aman ke preset bawaan bila aset custom korup/hilang
    let _ = set_active_pet_id(app, BUILTIN_PET_ID);
    ActivePetPayload {
        id: BUILTIN_PET_ID.to_string(),
        name: "Kucing Mungil (Bawaan)".to_string(),
        is_builtin: true,
        slots: HashMap::new(),
    }
}

pub fn list_pets(app: &AppHandle) -> Result<Vec<PetSummary>, String> {
    let active_id = get_active_pet_id(app);
    let mut list = vec![PetSummary {
        id: BUILTIN_PET_ID.to_string(),
        name: "Kucing Mungil (Bawaan)".to_string(),
        author: "DesktopPet AI".to_string(),
        is_builtin: true,
        is_active: active_id == BUILTIN_PET_ID,
        filled_slots: vec![
            "idle".into(),
            "walking".into(),
            "happy".into(),
            "dragged".into(),
            "sleep".into(),
        ],
        slot_count: 5,
        idle_data_url: None,
        updated_at: 0,
    }];

    let pets_dir = pets_root_dir(app)?;
    let entries = fs::read_dir(&pets_dir).map_err(|e| format!("Gagal membaca daftar pet: {e}"))?;

    let mut customs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(folder_name) = path.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        let Ok(clean_id) = sanitize_pet_id(folder_name) else {
            continue;
        };
        let Ok(manifest) = read_manifest(&path) else {
            continue;
        };

        let mut filled_slots = Vec::new();
        for slot in PET_SLOTS {
            if let Some(rel) = manifest.slots.get(slot) {
                if validate_relative_asset_path(rel).is_ok() && path.join(rel).exists() {
                    filled_slots.push(slot.to_string());
                }
            }
        }
        let idle_data_url = manifest
            .slots
            .get("idle")
            .and_then(|rel| read_slot_data_url(&path, rel));

        customs.push(PetSummary {
            id: clean_id.clone(),
            name: manifest.name,
            author: manifest.author,
            is_builtin: false,
            is_active: active_id == clean_id,
            slot_count: filled_slots.len(),
            filled_slots,
            idle_data_url,
            updated_at: manifest.updated_at,
        });
    }

    customs.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    list.extend(customs);
    Ok(list)
}

pub fn get_pet_detail(app: &AppHandle, pet_id: &str) -> Result<PetDetailPayload, String> {
    let active_id = get_active_pet_id(app);
    if pet_id == BUILTIN_PET_ID {
        return Ok(PetDetailPayload {
            id: BUILTIN_PET_ID.to_string(),
            name: "Kucing Mungil (Bawaan)".to_string(),
            author: "DesktopPet AI".to_string(),
            is_builtin: true,
            is_active: active_id == BUILTIN_PET_ID,
            slots: HashMap::new(),
        });
    }

    let clean_id = sanitize_pet_id(pet_id)?;
    let pet_dir = pets_root_dir(app)?.join(&clean_id);
    let manifest = read_manifest(&pet_dir)?;
    let mut slots = HashMap::new();
    for slot in PET_SLOTS {
        if let Some(rel) = manifest.slots.get(slot) {
            if let Some(url) = read_slot_data_url(&pet_dir, rel) {
                slots.insert(slot.to_string(), url);
            }
        }
    }

    Ok(PetDetailPayload {
        id: clean_id.clone(),
        name: manifest.name,
        author: manifest.author,
        is_builtin: false,
        is_active: active_id == clean_id,
        slots,
    })
}

pub fn create_custom_pet_from_path(
    app: &AppHandle,
    name: &str,
    author: &str,
    idle_file_path: &str,
) -> Result<PetDetailPayload, String> {
    let clean_name = name.trim();
    if clean_name.is_empty() || clean_name.chars().count() > 40 {
        return Err("Nama pet wajib diisi (maksimal 40 karakter).".to_string());
    }

    let src = Path::new(idle_file_path);
    let ext_hint = src.extension().and_then(|s| s.to_str());
    let meta = fs::metadata(src).map_err(|_| "File gambar idle tidak dapat diakses.".to_string())?;
    if meta.len() as usize > MAX_IMAGE_BYTES {
        return Err("Ukuran gambar melebihi batas maksimal 5 MB.".to_string());
    }
    let bytes = fs::read(src).map_err(|_| "Gagal membaca file gambar idle.".to_string())?;
    create_custom_pet_internal(app, clean_name, author.trim(), &bytes, ext_hint)
}

pub fn create_custom_pet_from_bytes(
    app: &AppHandle,
    name: &str,
    author: &str,
    idle_bytes: &[u8],
    ext_hint: Option<&str>,
) -> Result<PetDetailPayload, String> {
    let clean_name = name.trim();
    if clean_name.is_empty() || clean_name.chars().count() > 40 {
        return Err("Nama pet wajib diisi (maksimal 40 karakter).".to_string());
    }
    create_custom_pet_internal(app, clean_name, author.trim(), idle_bytes, ext_hint)
}

fn create_custom_pet_internal(
    app: &AppHandle,
    clean_name: &str,
    clean_author: &str,
    idle_bytes: &[u8],
    ext_hint: Option<&str>,
) -> Result<PetDetailPayload, String> {
    let (ext, _) = validate_image_bytes(idle_bytes, ext_hint)?;
    let pets_dir = pets_root_dir(app)?;
    let pet_id = generate_unique_pet_id(&pets_dir, clean_name);
    let pet_dir = pets_dir.join(&pet_id);
    let assets_dir = pet_dir.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| format!("Gagal membuat folder pet: {e}"))?;

    let rel_idle = format!("assets/idle.{ext}");
    if let Err(err) = fs::write(pet_dir.join(&rel_idle), idle_bytes) {
        let _ = fs::remove_dir_all(&pet_dir);
        return Err(format!("Gagal menyimpan gambar idle: {err}"));
    }

    let now = now_millis();
    let mut slots = HashMap::new();
    slots.insert("idle".to_string(), rel_idle);

    let manifest = PetManifest {
        schema_version: 1,
        id: pet_id.clone(),
        name: clean_name.to_string(),
        author: if clean_author.is_empty() {
            "Pengguna".to_string()
        } else {
            clean_author.chars().take(40).collect()
        },
        created_at: now,
        updated_at: now,
        slots,
    };

    if let Err(err) = write_manifest(&pet_dir, &manifest) {
        let _ = fs::remove_dir_all(&pet_dir);
        return Err(err);
    }

    get_pet_detail(app, &pet_id)
}

pub fn update_pet_meta(
    app: &AppHandle,
    pet_id: &str,
    name: &str,
    author: &str,
) -> Result<PetDetailPayload, String> {
    let clean_id = sanitize_pet_id(pet_id)?;
    let clean_name = name.trim();
    if clean_name.is_empty() || clean_name.chars().count() > 40 {
        return Err("Nama pet wajib diisi (maksimal 40 karakter).".to_string());
    }

    let pet_dir = pets_root_dir(app)?.join(&clean_id);
    let mut manifest = read_manifest(&pet_dir)?;
    manifest.name = clean_name.to_string();
    manifest.author = if author.trim().is_empty() {
        "Pengguna".to_string()
    } else {
        author.trim().chars().take(40).collect()
    };
    manifest.updated_at = now_millis();
    write_manifest(&pet_dir, &manifest)?;

    get_pet_detail(app, &clean_id)
}

pub fn upload_pet_slot_from_path(
    app: &AppHandle,
    pet_id: &str,
    slot: &str,
    file_path: &str,
) -> Result<PetDetailPayload, String> {
    let src = Path::new(file_path);
    let ext_hint = src.extension().and_then(|s| s.to_str());
    let meta = fs::metadata(src).map_err(|_| "File gambar tidak dapat diakses.".to_string())?;
    if meta.len() as usize > MAX_IMAGE_BYTES {
        return Err("Ukuran gambar melebihi batas maksimal 5 MB.".to_string());
    }
    let bytes = fs::read(src).map_err(|_| "Gagal membaca file gambar.".to_string())?;
    upload_pet_slot_bytes(app, pet_id, slot, &bytes, ext_hint)
}

pub fn upload_pet_slot_bytes(
    app: &AppHandle,
    pet_id: &str,
    slot: &str,
    bytes: &[u8],
    ext_hint: Option<&str>,
) -> Result<PetDetailPayload, String> {
    if !is_valid_slot(slot) {
        return Err("Nama slot gambar tidak dikenali.".to_string());
    }
    let clean_id = sanitize_pet_id(pet_id)?;
    let (ext, _) = validate_image_bytes(bytes, ext_hint)?;

    let pet_dir = pets_root_dir(app)?.join(&clean_id);
    let mut manifest = read_manifest(&pet_dir)?;
    let assets_dir = pet_dir.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| format!("Gagal membuat folder aset: {e}"))?;

    // Hapus file slot lama jika format ekstensinya berbeda
    if let Some(old_rel) = manifest.slots.get(slot) {
        if let Ok(clean_old) = validate_relative_asset_path(old_rel) {
            let _ = fs::remove_file(pet_dir.join(clean_old));
        }
    }

    let rel_path = format!("assets/{slot}.{ext}");
    fs::write(pet_dir.join(&rel_path), bytes)
        .map_err(|e| format!("Gagal menyimpan aset slot {slot}: {e}"))?;

    manifest.slots.insert(slot.to_string(), rel_path);
    manifest.updated_at = now_millis();
    write_manifest(&pet_dir, &manifest)?;

    get_pet_detail(app, &clean_id)
}

pub fn remove_pet_slot(app: &AppHandle, pet_id: &str, slot: &str) -> Result<PetDetailPayload, String> {
    if slot == "idle" {
        return Err("Slot 'idle' wajib ada dan tidak bisa dikosongkan.".to_string());
    }
    if !is_valid_slot(slot) {
        return Err("Nama slot gambar tidak dikenali.".to_string());
    }
    let clean_id = sanitize_pet_id(pet_id)?;
    let pet_dir = pets_root_dir(app)?.join(&clean_id);
    let mut manifest = read_manifest(&pet_dir)?;

    if let Some(old_rel) = manifest.slots.remove(slot) {
        if let Ok(clean_old) = validate_relative_asset_path(&old_rel) {
            let _ = fs::remove_file(pet_dir.join(clean_old));
        }
    }
    manifest.updated_at = now_millis();
    write_manifest(&pet_dir, &manifest)?;

    get_pet_detail(app, &clean_id)
}

pub fn delete_custom_pet(app: &AppHandle, pet_id: &str) -> Result<bool, String> {
    if pet_id == BUILTIN_PET_ID {
        return Err("Preset bawaan tidak dapat dihapus.".to_string());
    }
    let clean_id = sanitize_pet_id(pet_id)?;
    let was_active = get_active_pet_id(app) == clean_id;

    let pet_dir = pets_root_dir(app)?.join(&clean_id);
    if pet_dir.exists() {
        fs::remove_dir_all(&pet_dir).map_err(|e| format!("Gagal menghapus folder pet: {e}"))?;
    }

    if was_active {
        set_active_pet_id(app, BUILTIN_PET_ID)?;
    }
    Ok(was_active)
}

pub fn export_pet_zip(app: &AppHandle, pet_id: &str, dest_zip_path: &str) -> Result<(), String> {
    if pet_id == BUILTIN_PET_ID {
        return Err("Preset bawaan tidak perlu diekspor. Buat atau pilih pet custom untuk export .zip.".to_string());
    }
    let clean_id = sanitize_pet_id(pet_id)?;
    let pet_dir = pets_root_dir(app)?.join(&clean_id);
    let manifest = read_manifest(&pet_dir)?;

    let out_file = File::create(dest_zip_path)
        .map_err(|e| format!("Gagal membuat file .zip tujuan: {e}"))?;
    let mut zip = ZipWriter::new(out_file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut export_slots = HashMap::new();
    for slot in PET_SLOTS {
        if let Some(rel) = manifest.slots.get(slot) {
            let clean_rel = validate_relative_asset_path(rel)?;
            let src = pet_dir.join(&clean_rel);
            let bytes = fs::read(&src)
                .map_err(|_| format!("File aset untuk slot '{slot}' tidak ditemukan saat export."))?;
            let (ext, _) = validate_image_bytes(&bytes, None)?;
            let archive_rel = format!("assets/{slot}.{ext}");

            zip.start_file(&archive_rel, options)
                .map_err(|e| format!("Gagal menulis aset ke .zip: {e}"))?;
            zip.write_all(&bytes)
                .map_err(|e| format!("Gagal menulis data gambar ke .zip: {e}"))?;
            export_slots.insert(slot.to_string(), archive_rel);
        }
    }

    if !export_slots.contains_key("idle") {
        return Err("Slot wajib 'idle' tidak ditemukan untuk diekspor.".to_string());
    }

    let export_manifest = PetManifest {
        schema_version: 1,
        id: clean_id,
        name: manifest.name,
        author: manifest.author,
        created_at: manifest.created_at,
        updated_at: manifest.updated_at,
        slots: export_slots,
    };
    let manifest_json = serde_json::to_string_pretty(&export_manifest)
        .map_err(|e| format!("Gagal menyusun pet.json: {e}"))?;

    zip.start_file("pet.json", options)
        .map_err(|e| format!("Gagal menulis pet.json ke .zip: {e}"))?;
    zip.write_all(manifest_json.as_bytes())
        .map_err(|e| format!("Gagal mengisi pet.json ke .zip: {e}"))?;
    zip.finish()
        .map_err(|e| format!("Gagal menyelesaikan file .zip: {e}"))?;

    Ok(())
}

pub fn import_pet_zip(app: &AppHandle, zip_path: &str) -> Result<PetDetailPayload, String> {
    let meta = fs::metadata(zip_path)
        .map_err(|_| "File .zip tidak ditemukan atau tidak bisa diakses.".to_string())?;
    if meta.len() > MAX_ZIP_FILE_BYTES {
        return Err("Ukuran arsip .zip melebihi batas maksimal 25 MB.".to_string());
    }

    let file = File::open(zip_path).map_err(|_| "Gagal membuka file .zip.".to_string())?;
    let mut archive = ZipArchive::new(file)
        .map_err(|_| "Arsip .zip rusak atau bukan format ZIP yang valid.".to_string())?;

    if archive.len() == 0 {
        return Err("Arsip .zip kosong.".to_string());
    }
    if archive.len() > MAX_ZIP_ENTRIES {
        return Err("Arsip .zip mengandung terlalu banyak file (maksimal 24 entri).".to_string());
    }

    let mut raw_entries: HashMap<String, Vec<u8>> = HashMap::new();
    let mut total_bytes: usize = 0;

    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|_| "Gagal membaca entri di dalam arsip .zip.".to_string())?;

        // Proteksi path traversal (Zip Slip)
        let Some(enclosed) = entry.enclosed_name() else {
            return Err("Arsip .zip ditolak karena mengandung path tidak aman (path traversal).".to_string());
        };

        if entry.is_dir() {
            continue;
        }

        let norm = enclosed.to_string_lossy().replace('\\', "/");
        if norm.starts_with("__MACOSX/") {
            continue;
        }

        let is_manifest = norm == "pet.json" || norm.ends_with("/pet.json");
        let limit = if is_manifest { MAX_JSON_BYTES } else { MAX_IMAGE_BYTES };

        let mut buf = Vec::new();
        entry
            .take((limit + 1) as u64)
            .read_to_end(&mut buf)
            .map_err(|_| format!("Gagal mengekstrak entri '{norm}' dari arsip .zip."))?;

        if buf.len() > limit {
            return Err(format!(
                "Ukuran file '{norm}' di dalam .zip melebihi batas yang diizinkan."
            ));
        }

        total_bytes = total_bytes.saturating_add(buf.len());
        if total_bytes > MAX_ZIP_TOTAL_UNCOMPRESSED {
            return Err("Total ukuran isi arsip .zip melebihi batas maksimal 30 MB.".to_string());
        }

        raw_entries.insert(norm, buf);
    }

    // Dukung pet.json di root atau di dalam 1 folder pembungkus tunggal
    let entries = normalize_zip_root(raw_entries)?;

    let manifest_bytes = entries
        .get("pet.json")
        .ok_or_else(|| "Arsip .zip wajib memiliki file pet.json di root paket.".to_string())?;
    let imported_manifest: PetManifest = serde_json::from_slice(manifest_bytes)
        .map_err(|_| "Format pet.json di dalam arsip .zip tidak valid.".to_string())?;

    if imported_manifest.schema_version != 1 {
        return Err("Versi skema pet.json tidak didukung (harus schemaVersion = 1).".to_string());
    }

    let clean_name = imported_manifest.name.trim();
    if clean_name.is_empty() || clean_name.chars().count() > 40 {
        return Err("Nama pet pada pet.json tidak valid.".to_string());
    }

    if !imported_manifest.slots.contains_key("idle") {
        return Err("Paket .zip wajib memiliki slot 'idle' di pet.json.".to_string());
    }

    let mut validated_assets: HashMap<String, (&'static str, Vec<u8>)> = HashMap::new();
    for slot in PET_SLOTS {
        if let Some(rel) = imported_manifest.slots.get(slot) {
            let clean_rel = validate_relative_asset_path(rel)?;
            let key = clean_rel.to_string_lossy().replace('\\', "/");
            let bytes = entries
                .get(&key)
                .ok_or_else(|| format!("Aset '{key}' untuk slot '{slot}' tidak ada di dalam .zip."))?;
            let ext_hint = Path::new(&key).extension().and_then(|s| s.to_str());
            let (ext, _) = validate_image_bytes(bytes, ext_hint)?;
            validated_assets.insert(slot.to_string(), (ext, bytes.clone()));
        }
    }

    let pets_dir = pets_root_dir(app)?;
    let new_id = generate_unique_pet_id(&pets_dir, clean_name);
    let pet_dir = pets_dir.join(&new_id);
    let assets_dir = pet_dir.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| format!("Gagal membuat folder pet: {e}"))?;

    let mut saved_slots = HashMap::new();
    for (slot, (ext, bytes)) in validated_assets {
        let rel = format!("assets/{slot}.{ext}");
        if let Err(err) = fs::write(pet_dir.join(&rel), &bytes) {
            let _ = fs::remove_dir_all(&pet_dir);
            return Err(format!("Gagal menyimpan aset import '{slot}': {err}"));
        }
        saved_slots.insert(slot, rel);
    }

    let now = now_millis();
    let final_manifest = PetManifest {
        schema_version: 1,
        id: new_id.clone(),
        name: clean_name.to_string(),
        author: if imported_manifest.author.trim().is_empty() {
            "Pengguna".to_string()
        } else {
            imported_manifest.author.trim().chars().take(40).collect()
        },
        created_at: now,
        updated_at: now,
        slots: saved_slots,
    };

    if let Err(err) = write_manifest(&pet_dir, &final_manifest) {
        let _ = fs::remove_dir_all(&pet_dir);
        return Err(err);
    }

    get_pet_detail(app, &new_id)
}

fn normalize_zip_root(entries: HashMap<String, Vec<u8>>) -> Result<HashMap<String, Vec<u8>>, String> {
    if entries.contains_key("pet.json") {
        return Ok(entries);
    }

    let prefixes: Vec<&str> = entries
        .keys()
        .filter_map(|k| k.split('/').next())
        .collect();
    let Some(first_prefix) = prefixes.first().copied() else {
        return Ok(entries);
    };

    let all_share_prefix = prefixes.iter().all(|p| *p == first_prefix)
        && entries.keys().all(|k| k.contains('/'));
    if !all_share_prefix {
        return Ok(entries);
    }

    let strip = format!("{first_prefix}/");
    let mut normalized = HashMap::new();
    for (k, v) in entries {
        if let Some(rest) = k.strip_prefix(&strip) {
            if !rest.is_empty() {
                normalized.insert(rest.to_string(), v);
            }
        }
    }
    Ok(normalized)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn validates_magic_bytes_and_rejects_spoofed_files() {
        let png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR";
        assert_eq!(validate_image_bytes(png, Some("png")).unwrap().0, "png");

        let gif = b"GIF89a\x01\x00\x01\x00";
        assert_eq!(validate_image_bytes(gif, Some("gif")).unwrap().0, "gif");

        let webp = b"RIFF\x24\x00\x00\x00WEBPVP8 ";
        assert_eq!(validate_image_bytes(webp, Some("webp")).unwrap().0, "webp");

        let fake_png = b"<svg>not a png</svg>";
        assert!(validate_image_bytes(fake_png, Some("png")).is_err());

        let too_big = vec![0u8; MAX_IMAGE_BYTES + 1];
        assert!(validate_image_bytes(&too_big, Some("png")).is_err());
    }

    #[test]
    fn rejects_path_traversal_in_relative_paths_and_zip() {
        assert!(validate_relative_asset_path("../secret.png").is_err());
        assert!(validate_relative_asset_path("/etc/passwd").is_err());
        assert!(validate_relative_asset_path("assets/../../evil.png").is_err());
        assert!(validate_relative_asset_path("assets/idle.png").is_ok());

        let mut buf = Cursor::new(Vec::new());
        {
            let mut writer = ZipWriter::new(&mut buf);
            let opts = SimpleFileOptions::default();
            writer.start_file("../evil.png", opts).unwrap();
            writer.write_all(b"\x89PNG\r\n\x1a\n").unwrap();
            writer.finish().unwrap();
        }
        buf.set_position(0);
        let mut archive = ZipArchive::new(buf).unwrap();
        let entry = archive.by_index(0).unwrap();
        assert!(entry.enclosed_name().is_none());
    }
}
