use md5::{Digest, Md5};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthProfile {
    pub mode: String, // "offline" | "yggdrasil"
    pub username: String,
    pub uuid: String,
    pub access_token: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub yggdrasil_url: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub title_color: Option<String>,
    #[serde(default)]
    pub equipped_title_id: Option<String>,
    #[serde(default)]
    pub star_coins: i64,
    #[serde(default)]
    pub nick_change_cost_coins: i64,
    #[serde(default)]
    pub owned_cosmetics: Vec<String>,
    #[serde(default)]
    pub equipped_cape_id: Option<String>,
    #[serde(default)]
    pub equipped_trail_id: Option<String>,
    #[serde(default)]
    pub skin_url: Option<String>,
    #[serde(default)]
    pub skin_model: Option<String>,
    #[serde(default)]
    pub cape_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CosmeticItem {
    pub id: String,
    #[serde(rename = "type")]
    pub item_type: String,
    pub name: String,
    pub description: String,
    pub price: i64,
    pub preview_color: String,
    pub accent_color: String,
    #[serde(default)]
    pub texture_url: Option<String>,
    #[serde(default)]
    pub particle_key: Option<String>,
    #[serde(default)]
    pub title_text: Option<String>,
    #[serde(default)]
    pub title_color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CosmeticsCatalog {
    pub capes: Vec<CosmeticItem>,
    pub trails: Vec<CosmeticItem>,
    pub titles: Vec<CosmeticItem>,
}

/// Deterministic Minecraft Offline UUID v3 (matches Mojang Java implementation).
pub fn offline_uuid(username: &str) -> String {
    let mut hasher = Md5::new();
    hasher.update(format!("OfflinePlayer:{username}").as_bytes());
    let mut bytes = hasher.finalize();
    bytes[6] = (bytes[6] & 0x0f) | 0x30; // version 3
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
    hex::encode(bytes)
}

pub fn create_offline_profile(username: &str) -> AuthProfile {
    let clean = username.trim();
    let final_name = if clean.is_empty() { "Player" } else { clean };
    AuthProfile {
        mode: "offline".to_string(),
        username: final_name.to_string(),
        uuid: offline_uuid(final_name),
        access_token: "0".to_string(),
        yggdrasil_url: None,
        display_name: Some(final_name.to_string()),
        title: Some("离线旅人".to_string()),
        title_color: Some("7".to_string()),
        equipped_title_id: None,
        star_coins: 0,
        nick_change_cost_coins: 0,
        owned_cosmetics: Vec::new(),
        equipped_cape_id: None,
        equipped_trail_id: None,
        skin_url: None,
        skin_model: None,
        cape_url: None,
    }
}

#[derive(Debug, Deserialize)]
struct AuthAgentProfile {
    id: String,
    name: String,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VoxelHavenAccountMeta {
    pub display_name: Option<String>,
    pub title: Option<String>,
    pub title_color: Option<String>,
    pub equipped_title_id: Option<String>,
    #[serde(default)]
    pub star_coins: i64,
    #[serde(default)]
    pub nick_change_cost_coins: i64,
    #[serde(default)]
    pub owned_cosmetics: Vec<String>,
    pub equipped_cape_id: Option<String>,
    pub equipped_trail_id: Option<String>,
    pub skin_url: Option<String>,
    #[serde(default)]
    pub skin_model: Option<String>,
    pub cape_url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct YggdrasilAuthResponse {
    access_token: String,
    selected_profile: AuthAgentProfile,
    #[serde(default)]
    voxelhaven: Option<VoxelHavenAccountMeta>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegisterAccountResponse {
    username: String,
    uuid_no_dash: String,
    access_token: String,
    yggdrasil_url: String,
    #[serde(default)]
    voxelhaven: Option<VoxelHavenAccountMeta>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProfileActionResponse {
    profile: VoxelHavenAccountMeta,
}

fn http_client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))
}

fn apply_meta(profile: &mut AuthProfile, meta: VoxelHavenAccountMeta) {
    profile.display_name = meta.display_name.or_else(|| Some(profile.username.clone()));
    profile.title = meta.title;
    profile.title_color = meta.title_color;
    profile.equipped_title_id = meta.equipped_title_id;
    profile.star_coins = meta.star_coins;
    if meta.nick_change_cost_coins > 0 || profile.nick_change_cost_coins == 0 {
        profile.nick_change_cost_coins = meta.nick_change_cost_coins;
    }
    profile.owned_cosmetics = meta.owned_cosmetics;
    profile.equipped_cape_id = meta.equipped_cape_id;
    profile.equipped_trail_id = meta.equipped_trail_id;
    profile.skin_url = meta.skin_url;
    profile.skin_model = meta.skin_model;
    profile.cape_url = meta.cape_url;
}

/// Extracts normalized `scheme://host:effective_port` from a URL without pulling extra crates.
pub fn normalized_origin(raw_url: &str) -> Option<String> {
    let trimmed = raw_url.trim();
    let (scheme_raw, rest) = trimmed.split_once("://")?;
    let scheme = scheme_raw.to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return None;
    }
    let authority = rest.split(['/', '?', '#']).next()?;
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    if host_port.is_empty() {
        return None;
    }
    let (host, port) = if let Some(after_bracket) = host_port.strip_prefix('[') {
        let (ipv6, tail) = after_bracket.split_once(']')?;
        let explicit = tail.strip_prefix(':').and_then(|p| p.parse::<u16>().ok());
        (format!("[{}]", ipv6.to_ascii_lowercase()), explicit)
    } else if let Some((h, p)) = host_port.rsplit_once(':') {
        (h.to_ascii_lowercase(), p.parse::<u16>().ok())
    } else {
        (host_port.to_ascii_lowercase(), None)
    };
    let effective_port = port.unwrap_or(if scheme == "https" { 443 } else { 80 });
    Some(format!("{scheme}://{host}:{effective_port}"))
}

pub fn origins_match(a: &str, b: &str) -> bool {
    match (normalized_origin(a), normalized_origin(b)) {
        (Some(oa), Some(ob)) => oa == ob,
        _ => false,
    }
}

/// Blocks sending a stored Bearer Token to a different panel origin.
pub fn ensure_profile_matches_panel(panel_url: &str, profile: &AuthProfile) -> Result<(), String> {
    if profile.mode != "yggdrasil" {
        return Ok(());
    }
    let Some(bound) = profile.yggdrasil_url.as_deref() else {
        return Err("当前外置会话缺少绑定的面板来源地址，请重新登录".to_string());
    };
    if !origins_match(bound, panel_url) {
        return Err("面板地址已切换，出于安全考虑已阻止向新主机发送旧账号 Token，请重新登录".to_string());
    }
    Ok(())
}

pub fn login_yggdrasil(
    panel_url: &str,
    username: &str,
    password: &str,
) -> Result<AuthProfile, String> {
    let ygg_url = format!("{}/api/yggdrasil", panel_url.trim_end_matches('/'));
    let endpoint = format!("{ygg_url}/authserver/authenticate");
    let client = http_client()?;

    let resp = client
        .post(&endpoint)
        .json(&json!({
            "agent": { "name": "Minecraft", "version": 1 },
            "username": username,
            "password": password,
            "requestUser": false
        }))
        .send()
        .map_err(|e| format!("请求外置登录服务失败 ({endpoint}): {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        return Err(format!("外置登录失败 (HTTP {status}): {text}"));
    }

    let data: YggdrasilAuthResponse = resp
        .json()
        .map_err(|e| format!("解析登录响应失败: {e}"))?;

    let mut profile = AuthProfile {
        mode: "yggdrasil".to_string(),
        username: data.selected_profile.name,
        uuid: data.selected_profile.id,
        access_token: data.access_token,
        yggdrasil_url: Some(ygg_url),
        display_name: None,
        title: None,
        title_color: None,
        equipped_title_id: None,
        star_coins: 0,
        nick_change_cost_coins: 0,
        owned_cosmetics: Vec::new(),
        equipped_cape_id: None,
        equipped_trail_id: None,
        skin_url: None,
        skin_model: None,
        cape_url: None,
    };
    if let Some(meta) = data.voxelhaven {
        apply_meta(&mut profile, meta);
    }
    Ok(profile)
}

pub fn register_account(
    panel_url: &str,
    username: Option<&str>,
    display_name: Option<&str>,
    password: &str,
) -> Result<AuthProfile, String> {
    let endpoint = format!("{}/api/accounts/register", panel_url.trim_end_matches('/'));
    let client = http_client()?;
    let resp = client
        .post(&endpoint)
        .json(&json!({
            "username": username.unwrap_or("").trim(),
            "displayName": display_name.unwrap_or("").trim(),
            "password": password,
        }))
        .send()
        .map_err(|e| format!("请求注册服务失败 ({endpoint}): {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        return Err(format!("注册失败 (HTTP {status}): {text}"));
    }

    let data: RegisterAccountResponse = resp
        .json()
        .map_err(|e| format!("解析注册响应失败: {e}"))?;

    let mut profile = AuthProfile {
        mode: "yggdrasil".to_string(),
        username: data.username,
        uuid: data.uuid_no_dash,
        access_token: data.access_token,
        yggdrasil_url: Some(data.yggdrasil_url),
        display_name: None,
        title: None,
        title_color: None,
        equipped_title_id: None,
        star_coins: 100,
        nick_change_cost_coins: 0,
        owned_cosmetics: Vec::new(),
        equipped_cape_id: None,
        equipped_trail_id: None,
        skin_url: None,
        skin_model: None,
        cape_url: None,
    };
    if let Some(meta) = data.voxelhaven {
        apply_meta(&mut profile, meta);
    }
    Ok(profile)
}

pub fn fetch_player_profile(panel_url: &str, current: &AuthProfile) -> Result<AuthProfile, String> {
    ensure_profile_matches_panel(panel_url, current)?;
    let endpoint = format!("{}/api/player/me", panel_url.trim_end_matches('/'));
    let client = http_client()?;
    let resp = client
        .get(&endpoint)
        .bearer_auth(&current.access_token)
        .send()
        .map_err(|e| format!("刷新玩家信息失败 ({endpoint}): {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("刷新玩家信息失败 (HTTP {})", resp.status()));
    }
    let meta: VoxelHavenAccountMeta = resp
        .json()
        .map_err(|e| format!("解析玩家信息失败: {e}"))?;
    let mut updated = current.clone();
    apply_meta(&mut updated, meta);
    Ok(updated)
}

pub fn update_player_profile(
    panel_url: &str,
    current: &AuthProfile,
    display_name: Option<&str>,
    title: Option<&str>,
) -> Result<AuthProfile, String> {
    ensure_profile_matches_panel(panel_url, current)?;
    let endpoint = format!("{}/api/player/profile", panel_url.trim_end_matches('/'));
    let client = http_client()?;
    let resp = client
        .patch(&endpoint)
        .bearer_auth(&current.access_token)
        .json(&json!({
            "displayName": display_name,
            "title": title,
        }))
        .send()
        .map_err(|e| format!("更新玩家资料失败: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        return Err(format!("更新玩家资料失败 (HTTP {status}): {text}"));
    }
    let data: ProfileActionResponse = resp
        .json()
        .map_err(|e| format!("解析更新响应失败: {e}"))?;
    let mut updated = current.clone();
    apply_meta(&mut updated, data.profile);
    Ok(updated)
}

pub fn fetch_shop_catalog(panel_url: &str) -> Result<CosmeticsCatalog, String> {
    let endpoint = format!("{}/api/shop/catalog", panel_url.trim_end_matches('/'));
    let client = http_client()?;
    let resp = client
        .get(&endpoint)
        .send()
        .map_err(|e| format!("获取装扮商城失败 ({endpoint}): {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("获取装扮商城失败 (HTTP {})", resp.status()));
    }
    resp.json::<CosmeticsCatalog>()
        .map_err(|e| format!("解析商城清单失败: {e}"))
}

pub fn buy_cosmetic(
    panel_url: &str,
    current: &AuthProfile,
    item_id: &str,
    auto_equip: bool,
) -> Result<AuthProfile, String> {
    ensure_profile_matches_panel(panel_url, current)?;
    let endpoint = format!("{}/api/shop/buy", panel_url.trim_end_matches('/'));
    let client = http_client()?;
    let resp = client
        .post(&endpoint)
        .bearer_auth(&current.access_token)
        .json(&json!({ "itemId": item_id, "autoEquip": auto_equip }))
        .send()
        .map_err(|e| format!("购买装扮失败: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        return Err(format!("购买失败 (HTTP {status}): {text}"));
    }
    let data: ProfileActionResponse = resp
        .json()
        .map_err(|e| format!("解析购买响应失败: {e}"))?;
    let mut updated = current.clone();
    apply_meta(&mut updated, data.profile);
    Ok(updated)
}

pub fn equip_cosmetic(
    panel_url: &str,
    current: &AuthProfile,
    item_type: &str,
    item_id: Option<&str>,
) -> Result<AuthProfile, String> {
    ensure_profile_matches_panel(panel_url, current)?;
    let endpoint = format!("{}/api/shop/equip", panel_url.trim_end_matches('/'));
    let client = http_client()?;
    let resp = client
        .post(&endpoint)
        .bearer_auth(&current.access_token)
        .json(&json!({ "type": item_type, "itemId": item_id }))
        .send()
        .map_err(|e| format!("装备装扮失败: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        return Err(format!("装备失败 (HTTP {status}): {text}"));
    }
    let data: ProfileActionResponse = resp
        .json()
        .map_err(|e| format!("解析装备响应失败: {e}"))?;
    let mut updated = current.clone();
    apply_meta(&mut updated, data.profile);
    Ok(updated)
}

const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Pure-Rust RFC 4648 standard Base64 encoder (no extra crate dependencies).
pub fn base64_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    let (chunks, rem) = input.as_chunks::<3>();
    for chunk in chunks {
        let n = ((chunk[0] as u32) << 16) | ((chunk[1] as u32) << 8) | (chunk[2] as u32);
        out.push(B64_TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64_TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(B64_TABLE[((n >> 6) & 0x3f) as usize] as char);
        out.push(B64_TABLE[(n & 0x3f) as usize] as char);
    }
    match rem {
        [a] => {
            let n = (*a as u32) << 16;
            out.push(B64_TABLE[((n >> 18) & 0x3f) as usize] as char);
            out.push(B64_TABLE[((n >> 12) & 0x3f) as usize] as char);
            out.push('=');
            out.push('=');
        }
        [a, b] => {
            let n = ((*a as u32) << 16) | ((*b as u32) << 8);
            out.push(B64_TABLE[((n >> 18) & 0x3f) as usize] as char);
            out.push(B64_TABLE[((n >> 12) & 0x3f) as usize] as char);
            out.push(B64_TABLE[((n >> 6) & 0x3f) as usize] as char);
            out.push('=');
        }
        _ => {}
    }
    out
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

/// Pure-Rust RFC 4648 standard Base64 decoder (ignores ASCII whitespace).
pub fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    let cleaned: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if cleaned.is_empty() {
        return Ok(Vec::new());
    }
    if !cleaned.len().is_multiple_of(4) {
        return Err("Base64 长度无效（必须为 4 的倍数）".to_string());
    }
    let mut out = Vec::with_capacity((cleaned.len() / 4) * 3);
    let (chunks, _) = cleaned.as_chunks::<4>();
    let num_chunks = chunks.len();
    for (idx, chunk) in chunks.iter().enumerate() {
        let is_last = idx + 1 == num_chunks;
        let pad_count = match (chunk[2] == b'=', chunk[3] == b'=') {
            (false, false) => 0,
            (false, true) if is_last => 1,
            (true, true) if is_last => 2,
            _ => return Err("Base64 填充字符 '=' 位置非法".to_string()),
        };

        let a = b64_val(chunk[0]).ok_or_else(|| "Base64 包含非法字符".to_string())?;
        let b = b64_val(chunk[1]).ok_or_else(|| "Base64 包含非法字符".to_string())?;
        match pad_count {
            0 => {
                let c = b64_val(chunk[2]).ok_or_else(|| "Base64 包含非法字符".to_string())?;
                let d = b64_val(chunk[3]).ok_or_else(|| "Base64 包含非法字符".to_string())?;
                let n = ((a as u32) << 18) | ((b as u32) << 12) | ((c as u32) << 6) | (d as u32);
                out.push(((n >> 16) & 0xff) as u8);
                out.push(((n >> 8) & 0xff) as u8);
                out.push((n & 0xff) as u8);
            }
            1 => {
                let c = b64_val(chunk[2]).ok_or_else(|| "Base64 包含非法字符".to_string())?;
                let n = ((a as u32) << 18) | ((b as u32) << 12) | ((c as u32) << 6);
                out.push(((n >> 16) & 0xff) as u8);
                out.push(((n >> 8) & 0xff) as u8);
            }
            2 => {
                let n = ((a as u32) << 18) | ((b as u32) << 12);
                out.push(((n >> 16) & 0xff) as u8);
            }
            _ => unreachable!(),
        }
    }
    Ok(out)
}

const PNG_MAGIC: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
const MAX_SKIN_PNG_BYTES: usize = 2 * 1024 * 1024;

/// Validates raw skin PNG header and dimensions locally (64x64, 64x32, or 128x128; <= 2MB).
pub fn validate_skin_png_bytes(bytes: &[u8]) -> Result<(u32, u32), String> {
    if bytes.len() < 24 {
        return Err("皮肤文件过小，不是有效的 PNG 图片".to_string());
    }
    if bytes.len() > MAX_SKIN_PNG_BYTES {
        return Err("皮肤 PNG 文件不能超过 2 MB".to_string());
    }
    if bytes[..8] != PNG_MAGIC {
        return Err("皮肤文件格式无效（缺少 PNG 文件头）".to_string());
    }
    let ihdr_len = u32::from_be_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);
    if ihdr_len != 13 || &bytes[12..16] != b"IHDR" {
        return Err("皮肤 PNG 缺少有效的 IHDR 数据块".to_string());
    }
    let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    if !matches!((width, height), (64, 64) | (64, 32) | (128, 128)) {
        return Err(format!(
            "不支持的皮肤尺寸 {width}x{height}，仅支持 64x64、64x32 或 128x128 PNG"
        ));
    }
    Ok((width, height))
}

fn normalize_skin_model(model: &str) -> Result<&'static str, String> {
    match model.trim().to_ascii_lowercase().as_str() {
        "" | "default" | "classic" => Ok("default"),
        "slim" => Ok("slim"),
        other => Err(format!("不支持的皮肤模型: {other}（仅支持 default / slim）")),
    }
}

pub fn upload_player_skin(
    panel_url: &str,
    current: &AuthProfile,
    png_bytes: &[u8],
    model: &str,
) -> Result<AuthProfile, String> {
    ensure_profile_matches_panel(panel_url, current)?;
    validate_skin_png_bytes(png_bytes)?;
    let normalized_model = normalize_skin_model(model)?;
    let endpoint = format!("{}/api/player/skin", panel_url.trim_end_matches('/'));
    let client = http_client()?;
    let resp = client
        .post(&endpoint)
        .bearer_auth(&current.access_token)
        .json(&json!({
            "pngBase64": base64_encode(png_bytes),
            "model": normalized_model,
        }))
        .send()
        .map_err(|e| format!("上传皮肤失败 ({endpoint}): {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        return Err(format!("上传皮肤失败 (HTTP {status}): {text}"));
    }
    let data: ProfileActionResponse = resp
        .json()
        .map_err(|e| format!("解析上传皮肤响应失败: {e}"))?;
    let mut updated = current.clone();
    apply_meta(&mut updated, data.profile);
    Ok(updated)
}

pub fn set_player_skin_model(
    panel_url: &str,
    current: &AuthProfile,
    model: &str,
) -> Result<AuthProfile, String> {
    ensure_profile_matches_panel(panel_url, current)?;
    let normalized_model = normalize_skin_model(model)?;
    let endpoint = format!("{}/api/player/skin-model", panel_url.trim_end_matches('/'));
    let client = http_client()?;
    let resp = client
        .patch(&endpoint)
        .bearer_auth(&current.access_token)
        .json(&json!({ "model": normalized_model }))
        .send()
        .map_err(|e| format!("切换皮肤模型失败 ({endpoint}): {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        return Err(format!("切换皮肤模型失败 (HTTP {status}): {text}"));
    }
    let data: ProfileActionResponse = resp
        .json()
        .map_err(|e| format!("解析切换皮肤模型响应失败: {e}"))?;
    let mut updated = current.clone();
    apply_meta(&mut updated, data.profile);
    Ok(updated)
}

pub fn reset_player_skin(
    panel_url: &str,
    current: &AuthProfile,
) -> Result<AuthProfile, String> {
    ensure_profile_matches_panel(panel_url, current)?;
    let endpoint = format!("{}/api/player/skin", panel_url.trim_end_matches('/'));
    let client = http_client()?;
    let resp = client
        .delete(&endpoint)
        .bearer_auth(&current.access_token)
        .send()
        .map_err(|e| format!("重置皮肤失败 ({endpoint}): {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        return Err(format!("重置皮肤失败 (HTTP {status}): {text}"));
    }
    let data: ProfileActionResponse = resp
        .json()
        .map_err(|e| format!("解析重置皮肤响应失败: {e}"))?;
    let mut updated = current.clone();
    apply_meta(&mut updated, data.profile);
    Ok(updated)
}
