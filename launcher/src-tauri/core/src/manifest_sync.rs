use chrono::Utc;
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path};

pub fn validate_safe_filename(name: &str) -> Result<(), String> {
    if name.is_empty() || name == "." || name == ".." {
        return Err(format!("非法模组文件名: {name}"));
    }
    if name.contains('/') || name.contains('\\') {
        return Err(format!("模组文件名不允许包含路径分隔符: {name}"));
    }
    let mut comps = Path::new(name).components();
    match (comps.next(), comps.next()) {
        (Some(Component::Normal(_)), None) => Ok(()),
        _ => Err(format!("非法模组文件名路径: {name}")),
    }
}

use crate::state::normalize_loader;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestMod {
    pub id: String,
    pub name: String,
    pub file_name: String,
    pub version: String,
    pub size: u64,
    pub sha256: String,
    pub required: bool,
    pub enabled: bool,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub mod_loader: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    pub description: String,
    pub download_url: String,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestExtra {
    pub id: String,
    pub name: String,
    pub file_name: String,
    pub target_dir: String,
    pub size: u64,
    pub sha256: String,
    #[serde(default)]
    pub required: bool,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub overwrite_existing: bool,
    #[serde(default)]
    pub description: String,
    pub download_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DistributionManifest {
    pub loader: String,
    pub minecraft_version: String,
    pub loader_version: String,
    pub manifest_version: String,
    pub default_server_address: String,
    pub yggdrasil_url: String,
    pub server_name: String,
    pub updated_at: String,
    pub mods: Vec<ManifestMod>,
    #[serde(default)]
    pub extras: Vec<ManifestExtra>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub loader: String,
    pub instance_dir: String,
    pub mods_dir: String,
    pub downloaded: Vec<String>,
    pub verified: Vec<String>,
    pub removed: Vec<String>,
    pub skipped_optional: Vec<String>,
    #[serde(default)]
    pub extras_downloaded: Vec<String>,
    #[serde(default)]
    pub extras_verified: Vec<String>,
    #[serde(default)]
    pub extras_skipped: Vec<String>,
    #[serde(default)]
    pub extras_removed: Vec<String>,
    pub timestamp: String,
}

pub fn sha256_bytes(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

pub fn sha256_file(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("读取文件失败 {}: {e}", path.display()))?;
    Ok(sha256_bytes(&bytes))
}

pub fn fetch_manifest(panel_url: &str, loader: &str) -> Result<DistributionManifest, String> {
    let safe_loader = normalize_loader(loader);
    let url = format!("{}/api/distribution/manifest/{safe_loader}", panel_url.trim_end_matches('/'));
    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;

    let resp = client
        .get(&url)
        .send()
        .map_err(|e| format!("连接分发服务失败 ({url}): {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("拉取 {safe_loader} 清单失败: HTTP {}", resp.status()));
    }
    resp.json::<DistributionManifest>()
        .map_err(|e| format!("解析清单 JSON 失败: {e}"))
}

pub fn sync_instance(
    panel_url: &str,
    loader: &str,
    instance_dir: &Path,
    selected_optional_ids: Option<&[String]>,
) -> Result<(DistributionManifest, SyncReport), String> {
    let manifest = fetch_manifest(panel_url, loader)?;
    let mods_dir = instance_dir.join("mods");
    fs::create_dir_all(&mods_dir).map_err(|e| format!("创建 mods 目录失败: {e}"))?;

    let state_file = instance_dir.join(".vh-managed.json");
    let prev_managed: Vec<String> = fs::read_to_string(&state_file)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    let opt_set: HashSet<&str> = selected_optional_ids
        .map(|s| s.iter().map(String::as_str).collect())
        .unwrap_or_default();

    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| format!("创建下载客户端失败: {e}"))?;

    let mut downloaded = Vec::new();
    let mut verified = Vec::new();
    let mut skipped_optional = Vec::new();
    let mut active_files = HashSet::new();

    let mut required_files = HashSet::new();
    for mod_item in &manifest.mods {
        validate_safe_filename(&mod_item.file_name)?;
        if mod_item.required {
            required_files.insert(mod_item.file_name.clone());
        }
        if !mod_item.required && !mod_item.enabled {
            skipped_optional.push(mod_item.file_name.clone());
            continue;
        }
        if !mod_item.required && selected_optional_ids.is_some() && !opt_set.contains(mod_item.id.as_str()) {
            skipped_optional.push(mod_item.file_name.clone());
            continue;
        }

        active_files.insert(mod_item.file_name.clone());
        let target = mods_dir.join(&mod_item.file_name);

        if target.exists() {
            if let Ok(existing_hash) = sha256_file(&target) {
                if existing_hash.eq_ignore_ascii_case(&mod_item.sha256) {
                    verified.push(mod_item.file_name.clone());
                    continue;
                }
            }
        }

        let resp = client
            .get(&mod_item.download_url)
            .send()
            .map_err(|e| format!("下载模组 {} 失败: {e}", mod_item.file_name))?;
        if !resp.status().is_success() {
            return Err(format!("下载模组 {} 失败: HTTP {}", mod_item.file_name, resp.status()));
        }
        let bytes = resp
            .bytes()
            .map_err(|e| format!("读取模组 {} 数据失败: {e}", mod_item.file_name))?;
        let got_hash = sha256_bytes(&bytes);
        if !got_hash.eq_ignore_ascii_case(&mod_item.sha256) {
            return Err(format!(
                "模组 {} SHA-256 校验失败！期望 {}，实际 {}",
                mod_item.file_name, mod_item.sha256, got_hash
            ));
        }
        let tmp_target = mods_dir.join(format!(".{}.tmp", mod_item.file_name));
        fs::write(&tmp_target, &bytes)
            .map_err(|e| format!("写入临时文件 {} 失败: {e}", tmp_target.display()))?;
        crate::state::replace_file_safely(&tmp_target, &target)
            .map_err(|e| format!("写入 {} 失败: {e}", target.display()))?;
        downloaded.push(mod_item.file_name.clone());
    }

    let mut removed = Vec::new();
    for old_file in prev_managed {
        if validate_safe_filename(&old_file).is_err() {
            continue;
        }
        if !active_files.contains(&old_file) && !required_files.contains(&old_file) {
            let old_path = mods_dir.join(&old_file);
            if old_path.exists() {
                let _ = fs::remove_file(&old_path);
                removed.push(old_file);
            }
        }
    }

    let managed_vec: Vec<&String> = active_files.iter().collect();
    if let Ok(json) = serde_json::to_string_pretty(&managed_vec) {
        let _ = fs::write(&state_file, json);
    }

    // Sync optional extras (resourcepacks & config) with dedicated managed tracking.
    let extras_state_file = instance_dir.join(".vh-managed-extras.json");
    let prev_managed_extras: Vec<String> = fs::read_to_string(&extras_state_file)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    let prev_managed_set: HashSet<String> = prev_managed_extras.iter().cloned().collect();

    let mut extras_downloaded = Vec::new();
    let mut extras_verified = Vec::new();
    let mut extras_skipped = Vec::new();
    let mut managed_extras = HashSet::new();

    for extra in &manifest.extras {
        if extra.target_dir != "resourcepacks" && extra.target_dir != "config" {
            return Err(format!(
                "附加资源 {} 的 targetDir 非法: {}（仅允许 resourcepacks 或 config）",
                extra.id, extra.target_dir
            ));
        }
        validate_safe_filename(&extra.file_name)?;
        let rel_key = format!("{}/{}", extra.target_dir, extra.file_name);

        if !extra.enabled && !extra.required {
            extras_skipped.push(rel_key);
            continue;
        }

        let dir_path = instance_dir.join(&extra.target_dir);
        fs::create_dir_all(&dir_path)
            .map_err(|e| format!("创建 {} 目录失败: {e}", extra.target_dir))?;
        let target = dir_path.join(&extra.file_name);

        if !extra.overwrite_existing && target.exists() {
            // Keep tracking only if this launcher already managed the file previously;
            // never claim ownership of a pre-existing player local file.
            if prev_managed_set.contains(&rel_key) {
                managed_extras.insert(rel_key.clone());
            }
            extras_skipped.push(rel_key);
            continue;
        }

        if target.exists() {
            if let Ok(existing_hash) = sha256_file(&target) {
                if existing_hash.eq_ignore_ascii_case(&extra.sha256) {
                    managed_extras.insert(rel_key.clone());
                    extras_verified.push(rel_key);
                    continue;
                }
            }
        }

        let resp = client
            .get(&extra.download_url)
            .send()
            .map_err(|e| format!("下载附加资源 {} 失败: {e}", rel_key))?;
        if !resp.status().is_success() {
            return Err(format!(
                "下载附加资源 {} 失败: HTTP {}",
                rel_key,
                resp.status()
            ));
        }
        let bytes = resp
            .bytes()
            .map_err(|e| format!("读取附加资源 {} 数据失败: {e}", rel_key))?;
        let got_hash = sha256_bytes(&bytes);
        if !got_hash.eq_ignore_ascii_case(&extra.sha256) {
            return Err(format!(
                "附加资源 {} SHA-256 校验失败！期望 {}，实际 {}",
                rel_key, extra.sha256, got_hash
            ));
        }
        let tmp_target = dir_path.join(format!(".{}.tmp", extra.file_name));
        fs::write(&tmp_target, &bytes)
            .map_err(|e| format!("写入临时文件 {} 失败: {e}", tmp_target.display()))?;
        crate::state::replace_file_safely(&tmp_target, &target)
            .map_err(|e| format!("写入 {} 失败: {e}", target.display()))?;
        managed_extras.insert(rel_key.clone());
        extras_downloaded.push(rel_key);
    }

    let mut extras_removed = Vec::new();
    for old_rel in prev_managed_extras {
        // Only auto-remove stale managed resourcepacks; never delete player local config files.
        let Some(fname) = old_rel.strip_prefix("resourcepacks/") else {
            continue;
        };
        if validate_safe_filename(fname).is_err() {
            continue;
        }
        if !managed_extras.contains(&old_rel) {
            let old_path = instance_dir.join("resourcepacks").join(fname);
            if old_path.exists() {
                let _ = fs::remove_file(&old_path);
                extras_removed.push(old_rel);
            }
        }
    }

    let mut managed_extras_vec: Vec<String> = managed_extras.into_iter().collect();
    managed_extras_vec.sort();
    if let Ok(json) = serde_json::to_string_pretty(&managed_extras_vec) {
        let _ = fs::write(&extras_state_file, json);
    }

    Ok((
        manifest,
        SyncReport {
            loader: normalize_loader(loader).to_string(),
            instance_dir: instance_dir.to_string_lossy().to_string(),
            mods_dir: mods_dir.to_string_lossy().to_string(),
            downloaded,
            verified,
            removed,
            skipped_optional,
            extras_downloaded,
            extras_verified,
            extras_skipped,
            extras_removed,
            timestamp: Utc::now().to_rfc3339(),
        },
    ))
}
