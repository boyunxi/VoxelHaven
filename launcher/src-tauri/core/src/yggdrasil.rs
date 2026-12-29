use md5::{Digest, Md5};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthProfile {
    pub mode: String, // "offline" | "yggdrasil"
    pub username: String,
    pub uuid: String,
    pub access_token: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub yggdrasil_url: Option<String>,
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
    }
}

#[derive(Debug, Deserialize)]
struct AuthAgentProfile {
    id: String,
    name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct YggdrasilAuthResponse {
    access_token: String,
    selected_profile: AuthAgentProfile,
}

pub fn login_yggdrasil(panel_url: &str, username: &str, password: &str) -> Result<AuthProfile, String> {
    let ygg_url = format!("{}/api/yggdrasil", panel_url.trim_end_matches('/'));
    let endpoint = format!("{ygg_url}/authserver/authenticate");
    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))?;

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

    Ok(AuthProfile {
        mode: "yggdrasil".to_string(),
        username: data.selected_profile.name,
        uuid: data.selected_profile.id,
        access_token: data.access_token,
        yggdrasil_url: Some(ygg_url),
    })
}
