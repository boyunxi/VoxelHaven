use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use crate::authlib::ensure_authlib_injector;
use crate::manifest_sync::sha256_file;
use crate::state::normalize_loader;

pub const DEFAULT_NEOFORGE_VERSION: &str = "21.1.269";
pub const DEFAULT_NEOFORGE_INSTALLER_SHA256: &str =
    "055acc0e97ab089923f47359a3d1395e11a5e571fe152ace0af1f27745d3696c";
pub const DEFAULT_FABRIC_VERSION: &str = "0.20.1";
static TMP_FILE_COUNTER: AtomicUsize = AtomicUsize::new(1);
const MOJANG_MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const MOJANG_RESOURCES_BASE: &str = "https://resources.download.minecraft.net";
const FABRIC_META_BASE: &str = "https://meta.fabricmc.net/v2/versions/loader";
const NEOFORGE_MAVEN_BASE: &str = "https://maven.neoforged.net/releases/net/neoforged/neoforge";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapProgress {
    pub stage: String,
    pub message: String,
    pub current: u64,
    pub total: u64,
    pub percent: f32,
}

pub type ProgressCb<'a> = dyn Fn(BootstrapProgress) + Send + Sync + 'a;

#[derive(Debug, Clone)]
pub struct RuntimePrepareOptions<'a> {
    pub loader: &'a str,
    pub minecraft_version: &'a str,
    pub loader_version_hint: Option<&'a str>,
    pub runtime_dir: &'a Path,
    pub java_executable: &'a str,
    pub skip_assets: bool,
    pub ensure_authlib: bool,
    pub require_authlib: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedRuntime {
    pub loader: String,
    pub minecraft_version: String,
    pub version_id: String,
    pub main_class: String,
    pub java_executable: String,
    pub runtime_dir: String,
    pub libraries_dir: String,
    pub assets_dir: String,
    pub asset_index_id: String,
    pub classpath: Vec<String>,
    pub loader_jvm_args: Vec<String>,
    pub vanilla_jvm_args: Vec<String>,
    pub loader_game_args: Vec<String>,
    pub module_path: Vec<String>,
    pub authlib_injector_jar: Option<String>,
    pub authlib_version: Option<String>,
    #[serde(default)]
    pub authlib_cached: bool,
    pub assets_total: usize,
    pub assets_downloaded: usize,
    pub libraries_downloaded: usize,
}

#[derive(Debug, Clone, Deserialize)]
struct VersionManifestV2 {
    versions: Vec<VersionManifestEntry>,
}

#[derive(Debug, Clone, Deserialize)]
struct VersionManifestEntry {
    id: String,
    url: String,
    sha1: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VersionProfileJson {
    pub id: String,
    #[serde(rename = "inheritsFrom")]
    pub inherits_from: Option<String>,
    #[serde(rename = "mainClass")]
    pub main_class: String,
    #[serde(rename = "assetIndex")]
    pub asset_index: Option<AssetIndexInfo>,
    #[serde(default)]
    pub downloads: Option<VersionDownloads>,
    #[serde(default)]
    pub arguments: Option<VersionArguments>,
    #[serde(default)]
    pub libraries: Vec<LibraryEntry>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AssetIndexInfo {
    pub id: String,
    pub sha1: Option<String>,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VersionDownloads {
    pub client: Option<DownloadArtifact>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DownloadArtifact {
    pub path: Option<String>,
    pub sha1: Option<String>,
    pub size: Option<u64>,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VersionArguments {
    #[serde(default)]
    pub jvm: Vec<serde_json::Value>,
    #[serde(default)]
    pub game: Vec<serde_json::Value>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LibraryEntry {
    pub name: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub sha1: Option<String>,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default)]
    pub size: Option<u64>,
    #[serde(default)]
    pub downloads: Option<LibraryDownloads>,
    #[serde(default)]
    pub rules: Vec<Rule>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LibraryDownloads {
    pub artifact: Option<DownloadArtifact>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Rule {
    pub action: String,
    #[serde(default)]
    pub os: Option<OsRule>,
    #[serde(default)]
    pub features: Option<HashMap<String, bool>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct OsRule {
    pub name: Option<String>,
    pub arch: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct AssetIndexFile {
    objects: HashMap<String, AssetObject>,
}

#[derive(Debug, Clone, Deserialize)]
struct AssetObject {
    hash: String,
    size: u64,
}

#[derive(Debug, Clone)]
struct DownloadTask {
    url: String,
    dest: PathBuf,
    sha1: Option<String>,
    sha256: Option<String>,
    expected_size: Option<u64>,
    label: String,
}

pub fn sha1_bytes(bytes: &[u8]) -> String {
    let mut hasher = Sha1::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

pub fn sha1_file(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("读取文件失败 {}: {e}", path.display()))?;
    Ok(sha1_bytes(&bytes))
}

pub fn classpath_separator() -> &'static str {
    if cfg!(windows) {
        ";"
    } else {
        ":"
    }
}

pub fn current_mc_os_name() -> &'static str {
    if cfg!(target_os = "macos") {
        "osx"
    } else if cfg!(windows) {
        "windows"
    } else {
        "linux"
    }
}

pub fn current_mc_arch() -> &'static str {
    if cfg!(target_arch = "x86") {
        "x86"
    } else if cfg!(target_arch = "aarch64") {
        "arm64"
    } else {
        "x86_64"
    }
}

/// Evaluates Mojang `rules` array against explicit `(os_name, os_arch)`.
pub fn rules_allow_os(rules: &[Rule], os_name: &str, os_arch: &str) -> bool {
    if rules.is_empty() {
        return true;
    }
    let mut allowed = false;
    for rule in rules {
        if rule.features.as_ref().is_some_and(|f| !f.is_empty()) {
            continue;
        }
        let os_matches = match &rule.os {
            None => true,
            Some(os) => {
                let name_ok = os
                    .name
                    .as_deref()
                    .is_none_or(|n| n.eq_ignore_ascii_case(os_name));
                let arch_ok = os.arch.as_deref().is_none_or(|a| {
                    let lower = a.to_ascii_lowercase();
                    if lower == "x86" {
                        os_arch == "x86"
                    } else if lower == "arm64" || lower == "aarch64" {
                        os_arch == "arm64" || os_arch == "aarch64"
                    } else {
                        os_arch.eq_ignore_ascii_case(&lower)
                    }
                });
                name_ok && arch_ok
            }
        };
        if os_matches {
            allowed = rule.action.eq_ignore_ascii_case("allow");
        }
    }
    allowed
}

pub fn rules_allow_current_os(rules: &[Rule]) -> bool {
    rules_allow_os(rules, current_mc_os_name(), current_mc_arch())
}

/// Converts Maven coordinates (`group:artifact:version[:classifier][@ext]`) into a relative repo path.
pub fn maven_coord_to_rel_path(coord: &str) -> Result<String, String> {
    let trimmed = coord.trim();
    let (main, ext) = match trimmed.split_once('@') {
        Some((m, e)) if !e.is_empty() => (m, e),
        Some(_) => return Err(format!("非法 Maven 坐标扩展名: {coord}")),
        None => (trimmed, "jar"),
    };
    let parts: Vec<&str> = main.split(':').collect();
    if parts.len() < 3 || parts.len() > 4 {
        return Err(format!("非法 Maven 坐标: {coord}"));
    }
    let group = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    if group.is_empty() || artifact.is_empty() || version.is_empty() {
        return Err(format!("Maven 坐标字段为空: {coord}"));
    }
    let file_name = if let Some(classifier) = parts.get(3).filter(|c| !c.is_empty()) {
        format!("{artifact}-{version}-{classifier}.{ext}")
    } else {
        format!("{artifact}-{version}.{ext}")
    };
    Ok(format!("{group}/{artifact}/{version}/{file_name}"))
}

/// Returns deduplication key `group:artifact:classifier` so child loaders override parent libraries.
pub fn maven_dedup_key(coord: &str) -> String {
    let main = coord.split('@').next().unwrap_or(coord).trim();
    let parts: Vec<&str> = main.split(':').collect();
    let group = parts.first().copied().unwrap_or("");
    let artifact = parts.get(1).copied().unwrap_or("");
    let classifier = parts.get(3).copied().unwrap_or("");
    format!("{group}:{artifact}:{classifier}")
}

fn extract_version_token(hint: &str) -> Option<String> {
    for raw in hint.split(|c: char| c.is_whitespace() || c == '+' || c == ',' || c == ')') {
        let tok = raw.trim_start_matches(['v', '(']);
        if tok.contains('.')
            && tok.chars().next().is_some_and(|c| c.is_ascii_digit())
            && tok
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
        {
            return Some(tok.to_string());
        }
    }
    None
}

pub fn parse_neoforge_version(loader_version_hint: Option<&str>) -> String {
    let Some(hint) = loader_version_hint.map(str::trim).filter(|s| !s.is_empty()) else {
        return DEFAULT_NEOFORGE_VERSION.to_string();
    };
    if let Some(idx) = hint.to_ascii_lowercase().find("neoforge") {
        let after = &hint[idx + "neoforge".len()..];
        if let Some(ver) = extract_version_token(after) {
            return ver;
        }
    }
    extract_version_token(hint).unwrap_or_else(|| DEFAULT_NEOFORGE_VERSION.to_string())
}

pub fn parse_fabric_version(loader_version_hint: Option<&str>) -> String {
    let Some(hint) = loader_version_hint.map(str::trim).filter(|s| !s.is_empty()) else {
        return DEFAULT_FABRIC_VERSION.to_string();
    };
    extract_version_token(hint).unwrap_or_else(|| DEFAULT_FABRIC_VERSION.to_string())
}

fn emit(cb: Option<&ProgressCb<'_>>, stage: &str, message: impl Into<String>, current: u64, total: u64, percent: f32) {
    if let Some(f) = cb {
        f(BootstrapProgress {
            stage: stage.to_string(),
            message: message.into(),
            current,
            total,
            percent: percent.clamp(0.0, 100.0),
        });
    }
}

fn make_http_client(timeout_secs: u64) -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .connect_timeout(Duration::from_secs(12))
        .user_agent("VoxelHaven-Launcher/1.0")
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))
}

fn verify_file_hashes(path: &Path, sha1: Option<&str>, sha256: Option<&str>, expected_size: Option<u64>) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    if let Some(sz) = expected_size {
        if meta.len() != sz {
            return false;
        }
    } else if meta.len() == 0 {
        return false;
    }
    if let Some(expected) = sha256 {
        if !sha256_file(path)
            .map(|got| got.eq_ignore_ascii_case(expected))
            .unwrap_or(false)
        {
            return false;
        }
    } else if let Some(expected) = sha1 {
        if !sha1_file(path)
            .map(|got| got.eq_ignore_ascii_case(expected))
            .unwrap_or(false)
        {
            return false;
        }
    }
    true
}

fn download_file_verified(
    client: &Client,
    url: &str,
    dest: &Path,
    sha1: Option<&str>,
    sha256: Option<&str>,
    expected_size: Option<u64>,
    label: &str,
) -> Result<bool, String> {
    if verify_file_hashes(dest, sha1, sha256, expected_size) {
        return Ok(false);
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("创建目录 {} 失败: {e}", parent.display()))?;
    }
    let fname = dest
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let seq = TMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp = dest.with_file_name(format!(".{fname}.{seq}.tmp"));

    let mut last_err = String::new();
    for attempt in 1..=3u32 {
        match client.get(url).send() {
            Ok(resp) if resp.status().is_success() => match resp.bytes() {
                Ok(bytes) => {
                    if let Some(sz) = expected_size {
                        if bytes.len() as u64 != sz {
                            last_err = format!("大小不匹配 (期望 {sz}, 实际 {})", bytes.len());
                            continue;
                        }
                    }
                    if let Some(expected) = sha256 {
                        let got = crate::manifest_sync::sha256_bytes(&bytes);
                        if !got.eq_ignore_ascii_case(expected) {
                            last_err = format!("SHA-256 校验失败 (期望 {expected}, 实际 {got})");
                            continue;
                        }
                    } else if let Some(expected) = sha1 {
                        let got = sha1_bytes(&bytes);
                        if !got.eq_ignore_ascii_case(expected) {
                            last_err = format!("SHA-1 校验失败 (期望 {expected}, 实际 {got})");
                            continue;
                        }
                    }
                    fs::write(&tmp, &bytes)
                        .map_err(|e| format!("写入临时文件 {} 失败: {e}", tmp.display()))?;
                    crate::state::replace_file_safely(&tmp, dest)?;
                    return Ok(true);
                }
                Err(e) => {
                    last_err = format!("读取响应体失败: {e}");
                }
            },
            Ok(resp) => {
                last_err = format!("HTTP {}", resp.status());
            }
            Err(e) => {
                last_err = format!("请求失败: {e}");
            }
        }
        if attempt < 3 {
            std::thread::sleep(Duration::from_millis(250 * u64::from(attempt)));
        }
    }
    let _ = fs::remove_file(&tmp);
    Err(format!("下载 {label} 失败 ({url}): {last_err}"))
}

fn download_batch_parallel<F>(
    client: &Client,
    tasks: Vec<DownloadTask>,
    concurrency: usize,
    on_tick: F,
) -> Result<usize, String>
where
    F: Fn(usize, usize, &str) + Send + Sync,
{
    let total = tasks.len();
    if total == 0 {
        return Ok(0);
    }
    let workers = concurrency.max(1).min(total);
    let next_idx = AtomicUsize::new(0);
    let done_count = AtomicUsize::new(0);
    let downloaded_count = AtomicUsize::new(0);
    let first_err: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));

    std::thread::scope(|scope| {
        for _ in 0..workers {
            let tasks_ref = &tasks;
            let next_ref = &next_idx;
            let done_ref = &done_count;
            let dl_ref = &downloaded_count;
            let err_ref = Arc::clone(&first_err);
            let tick_ref = &on_tick;

            scope.spawn(move || loop {
                if err_ref.lock().ok().is_some_and(|e| e.is_some()) {
                    break;
                }
                let idx = next_ref.fetch_add(1, Ordering::Relaxed);
                if idx >= total {
                    break;
                }
                let task = &tasks_ref[idx];
                match download_file_verified(
                    client,
                    &task.url,
                    &task.dest,
                    task.sha1.as_deref(),
                    task.sha256.as_deref(),
                    task.expected_size,
                    &task.label,
                ) {
                    Ok(did_dl) => {
                        if did_dl {
                            dl_ref.fetch_add(1, Ordering::Relaxed);
                        }
                        let done = done_ref.fetch_add(1, Ordering::Relaxed) + 1;
                        tick_ref(done, total, &task.label);
                    }
                    Err(e) => {
                        if let Ok(mut guard) = err_ref.lock() {
                            if guard.is_none() {
                                *guard = Some(e);
                            }
                        }
                        break;
                    }
                }
            });
        }
    });

    if let Some(err) = first_err.lock().ok().and_then(|mut g| g.take()) {
        return Err(err);
    }
    Ok(downloaded_count.load(Ordering::Relaxed))
}

fn ensure_vanilla_profile(
    client: &Client,
    runtime_dir: &Path,
    mc_version: &str,
    on_progress: Option<&ProgressCb<'_>>,
) -> Result<(VersionProfileJson, PathBuf), String> {
    let ver_dir = runtime_dir.join("versions").join(mc_version);
    let json_path = ver_dir.join(format!("{mc_version}.json"));
    let jar_path = ver_dir.join(format!("{mc_version}.jar"));

    if !json_path.is_file() {
        emit(
            on_progress,
            "vanilla",
            format!("正在拉取 Mojang {mc_version} 版本清单..."),
            0,
            1,
            2.0,
        );
        let manifest_resp = client
            .get(MOJANG_MANIFEST_URL)
            .send()
            .map_err(|e| format!("请求 Mojang 版本清单失败: {e}"))?;
        if !manifest_resp.status().is_success() {
            return Err(format!(
                "请求 Mojang 版本清单失败: HTTP {}",
                manifest_resp.status()
            ));
        }
        let manifest: VersionManifestV2 = manifest_resp
            .json()
            .map_err(|e| format!("解析 Mojang 版本清单失败: {e}"))?;
        let entry = manifest
            .versions
            .into_iter()
            .find(|v| v.id == mc_version)
            .ok_or_else(|| format!("Mojang 清单中未找到版本 {mc_version}"))?;
        download_file_verified(
            client,
            &entry.url,
            &json_path,
            entry.sha1.as_deref(),
            None,
            None,
            &format!("{mc_version}.json"),
        )?;
    }

    let raw = fs::read_to_string(&json_path)
        .map_err(|e| format!("读取 {} 失败: {e}", json_path.display()))?;
    let profile: VersionProfileJson = serde_json::from_str(&raw)
        .map_err(|e| format!("解析 {} 失败: {e}", json_path.display()))?;

    let client_dl = profile
        .downloads
        .as_ref()
        .and_then(|d| d.client.as_ref())
        .ok_or_else(|| format!("{mc_version}.json 缺少 downloads.client"))?;

    emit(
        on_progress,
        "vanilla",
        format!("校验/下载 Minecraft {mc_version} 客户端核心 JAR..."),
        0,
        1,
        6.0,
    );
    download_file_verified(
        client,
        &client_dl.url,
        &jar_path,
        client_dl.sha1.as_deref(),
        None,
        client_dl.size,
        &format!("{mc_version}.jar"),
    )?;

    Ok((profile, jar_path))
}

fn library_rel_path(lib: &LibraryEntry) -> Result<String, String> {
    if let Some(path) = lib
        .downloads
        .as_ref()
        .and_then(|d| d.artifact.as_ref())
        .and_then(|a| a.path.as_deref())
        .filter(|s| !s.is_empty())
    {
        return Ok(path.trim_start_matches('/').to_string());
    }
    maven_coord_to_rel_path(&lib.name)
}

fn library_download_task(lib: &LibraryEntry, libraries_dir: &Path) -> Result<Option<DownloadTask>, String> {
    let rel = library_rel_path(lib)?;
    let dest = libraries_dir.join(&rel);
    if let Some(art) = lib.downloads.as_ref().and_then(|d| d.artifact.as_ref()) {
        if art.url.is_empty() {
            return Ok(None);
        }
        return Ok(Some(DownloadTask {
            url: art.url.clone(),
            dest,
            sha1: art.sha1.clone().or_else(|| lib.sha1.clone()),
            sha256: lib.sha256.clone(),
            expected_size: art.size.or(lib.size),
            label: lib.name.clone(),
        }));
    }
    if let Some(base_url) = lib.url.as_deref().filter(|s| !s.is_empty()) {
        let url = format!("{}/{rel}", base_url.trim_end_matches('/'));
        return Ok(Some(DownloadTask {
            url,
            dest,
            sha1: lib.sha1.clone(),
            sha256: lib.sha256.clone(),
            expected_size: lib.size,
            label: lib.name.clone(),
        }));
    }
    Ok(None)
}

fn ensure_libraries(
    client: &Client,
    libraries: &[LibraryEntry],
    libraries_dir: &Path,
    stage: &str,
    pct_start: f32,
    pct_end: f32,
    on_progress: Option<&ProgressCb<'_>>,
) -> Result<usize, String> {
    let mut tasks = Vec::new();
    for lib in libraries {
        if !rules_allow_current_os(&lib.rules) {
            continue;
        }
        if let Some(task) = library_download_task(lib, libraries_dir)? {
            tasks.push(task);
        }
    }
    let total = tasks.len();
    emit(
        on_progress,
        stage,
        format!("正在校验/下载依赖库 ({total} 个)..."),
        0,
        total as u64,
        pct_start,
    );
    let span = pct_end - pct_start;
    let dl = download_batch_parallel(client, tasks, 12, |done, tot, label| {
        if done == 1 || done == tot || done % 5 == 0 {
            let pct = pct_start + span * (done as f32 / tot.max(1) as f32);
            emit(
                on_progress,
                stage,
                format!("依赖库 {done}/{tot}: {label}"),
                done as u64,
                tot as u64,
                pct,
            );
        }
    })?;
    Ok(dl)
}

fn ensure_assets(
    client: &Client,
    runtime_dir: &Path,
    asset_index: &AssetIndexInfo,
    skip_assets: bool,
    on_progress: Option<&ProgressCb<'_>>,
) -> Result<(usize, usize), String> {
    let assets_dir = runtime_dir.join("assets");
    let indexes_dir = assets_dir.join("indexes");
    let objects_dir = assets_dir.join("objects");
    fs::create_dir_all(&indexes_dir).map_err(|e| format!("创建 assets/indexes 失败: {e}"))?;
    fs::create_dir_all(&objects_dir).map_err(|e| format!("创建 assets/objects 失败: {e}"))?;

    let index_path = indexes_dir.join(format!("{}.json", asset_index.id));
    emit(
        on_progress,
        "assets",
        format!("正在校验/拉取资源索引 {}...", asset_index.id),
        0,
        1,
        28.0,
    );
    download_file_verified(
        client,
        &asset_index.url,
        &index_path,
        asset_index.sha1.as_deref(),
        None,
        None,
        &format!("assetIndex-{}.json", asset_index.id),
    )?;

    if skip_assets {
        return Ok((0, 0));
    }

    let raw = fs::read_to_string(&index_path)
        .map_err(|e| format!("读取资源索引失败 {}: {e}", index_path.display()))?;
    let parsed: AssetIndexFile =
        serde_json::from_str(&raw).map_err(|e| format!("解析资源索引 JSON 失败: {e}"))?;

    // Deduplicate identical asset hashes
    let mut seen = HashSet::new();
    let mut unique_objects = Vec::new();
    for obj in parsed.objects.into_values() {
        if seen.insert(obj.hash.clone()) {
            unique_objects.push(obj);
        }
    }
    let total = unique_objects.len();

    let mut missing = Vec::new();
    for obj in &unique_objects {
        if obj.hash.len() < 2 {
            continue;
        }
        let prefix = &obj.hash[..2];
        let dest = objects_dir.join(prefix).join(&obj.hash);
        let ok = fs::metadata(&dest)
            .map(|m| m.is_file() && m.len() == obj.size)
            .unwrap_or(false);
        if !ok {
            missing.push(DownloadTask {
                url: format!("{MOJANG_RESOURCES_BASE}/{prefix}/{}", obj.hash),
                dest,
                sha1: Some(obj.hash.clone()),
                sha256: None,
                expected_size: Some(obj.size),
                label: obj.hash[..8.min(obj.hash.len())].to_string(),
            });
        }
    }

    if missing.is_empty() {
        emit(
            on_progress,
            "assets",
            format!("游戏资源已全部就绪 ({total} 个对象)"),
            total as u64,
            total as u64,
            68.0,
        );
        return Ok((total, 0));
    }

    let missing_count = missing.len();
    emit(
        on_progress,
        "assets",
        format!("正在下载缺失资源 ({missing_count}/{total})..."),
        (total - missing_count) as u64,
        total as u64,
        30.0,
    );
    let dl = download_batch_parallel(client, missing, 16, |done, tot, _label| {
        if done == 1 || done == tot || done % 25 == 0 {
            let pct = 30.0 + 38.0 * (done as f32 / tot.max(1) as f32);
            emit(
                on_progress,
                "assets",
                format!("下载游戏资源 {done}/{tot} (总计 {total})"),
                (total - tot + done) as u64,
                total as u64,
                pct,
            );
        }
    })?;
    Ok((total, dl))
}

fn ensure_fabric_profile(
    client: &Client,
    runtime_dir: &Path,
    mc_version: &str,
    fabric_version: &str,
    on_progress: Option<&ProgressCb<'_>>,
) -> Result<VersionProfileJson, String> {
    let version_id = format!("fabric-loader-{fabric_version}-{mc_version}");
    let json_path = runtime_dir
        .join("versions")
        .join(&version_id)
        .join(format!("{version_id}.json"));
    if !json_path.is_file() {
        let url = format!("{FABRIC_META_BASE}/{mc_version}/{fabric_version}/profile/json");
        emit(
            on_progress,
            "loader",
            format!("正在拉取 Fabric Loader {fabric_version} 配置..."),
            0,
            1,
            72.0,
        );
        download_file_verified(client, &url, &json_path, None, None, None, &format!("{version_id}.json"))?;
    }
    let raw = fs::read_to_string(&json_path)
        .map_err(|e| format!("读取 Fabric 配置失败 {}: {e}", json_path.display()))?;
    serde_json::from_str(&raw).map_err(|e| format!("解析 Fabric 配置 JSON 失败: {e}"))
}

fn has_zip_magic_file(path: &Path) -> bool {
    use std::io::Read;
    let Ok(mut f) = fs::File::open(path) else {
        return false;
    };
    let mut header = [0u8; 4];
    f.read_exact(&mut header).is_ok() && header == [b'P', b'K', 0x03, 0x04]
}

fn neoforge_is_installed(runtime_dir: &Path, nf_version: &str) -> bool {
    let json_path = runtime_dir
        .join("versions")
        .join(format!("neoforge-{nf_version}"))
        .join(format!("neoforge-{nf_version}.json"));
    let client_jar = runtime_dir
        .join("libraries")
        .join("net")
        .join("neoforged")
        .join("neoforge")
        .join(nf_version)
        .join(format!("neoforge-{nf_version}-client.jar"));
    json_path.is_file() && client_jar.is_file()
}

/// Extracts and validates a lowercase hex digest of exact length (e.g. 64 for SHA-256, 40 for SHA-1).
pub fn parse_hex_digest(raw: &str, expected_len: usize) -> Option<String> {
    let token = raw.split_whitespace().next()?.trim().to_ascii_lowercase();
    if token.len() == expected_len && token.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(token)
    } else {
        None
    }
}

/// Resolves the expected `(sha1, sha256)` checksum for a NeoForge installer JAR.
/// Uses the pinned SHA-256 for the default version and fetches Maven sidecars for custom versions.
pub fn resolve_neoforge_installer_checksum(
    client: &Client,
    nf_version: &str,
    installer_url: &str,
) -> Result<(Option<String>, Option<String>), String> {
    if nf_version == DEFAULT_NEOFORGE_VERSION {
        return Ok((None, Some(DEFAULT_NEOFORGE_INSTALLER_SHA256.to_string())));
    }
    let sha256_url = format!("{installer_url}.sha256");
    if let Ok(resp) = client.get(&sha256_url).send() {
        if resp.status().is_success() {
            if let Ok(text) = resp.text() {
                if let Some(digest) = parse_hex_digest(&text, 64) {
                    return Ok((None, Some(digest)));
                }
            }
        }
    }
    let sha1_url = format!("{installer_url}.sha1");
    if let Ok(resp) = client.get(&sha1_url).send() {
        if resp.status().is_success() {
            if let Ok(text) = resp.text() {
                if let Some(digest) = parse_hex_digest(&text, 40) {
                    return Ok((Some(digest), None));
                }
            }
        }
    }
    Err(format!(
        "无法获取 NeoForge {nf_version} Installer 的有效校验和（{sha256_url} / {sha1_url}），已拒绝执行未校验安装器"
    ))
}

fn ensure_neoforge_profile(
    client: &Client,
    runtime_dir: &Path,
    nf_version: &str,
    java_executable: &str,
    on_progress: Option<&ProgressCb<'_>>,
) -> Result<VersionProfileJson, String> {
    let version_id = format!("neoforge-{nf_version}");
    let json_path = runtime_dir
        .join("versions")
        .join(&version_id)
        .join(format!("{version_id}.json"));

    if !neoforge_is_installed(runtime_dir, nf_version) {
        let installer_dir = runtime_dir.join("installers");
        fs::create_dir_all(&installer_dir)
            .map_err(|e| format!("创建 installers 目录失败: {e}"))?;
        let installer_jar = installer_dir.join(format!("neoforge-{nf_version}-installer.jar"));
        let url = format!("{NEOFORGE_MAVEN_BASE}/{nf_version}/neoforge-{nf_version}-installer.jar");
        let (expected_sha1, expected_sha256) =
            resolve_neoforge_installer_checksum(client, nf_version, &url)?;

        emit(
            on_progress,
            "loader",
            format!("正在校验/下载 NeoForge {nf_version} Installer..."),
            0,
            1,
            70.0,
        );
        download_file_verified(
            client,
            &url,
            &installer_jar,
            expected_sha1.as_deref(),
            expected_sha256.as_deref(),
            None,
            &format!("neoforge-{nf_version}-installer.jar"),
        )?;

        if !has_zip_magic_file(&installer_jar)
            || !verify_file_hashes(
                &installer_jar,
                expected_sha1.as_deref(),
                expected_sha256.as_deref(),
                None,
            )
        {
            return Err(format!(
                "NeoForge {nf_version} Installer 校验失败，已拒绝执行: {}",
                installer_jar.display()
            ));
        }

        // NeoForge --installClient requires launcher_profiles.json to exist in the target dir.
        let profiles_json = runtime_dir.join("launcher_profiles.json");
        if !profiles_json.is_file() {
            fs::write(&profiles_json, "{\"profiles\":{}}\n")
                .map_err(|e| format!("创建 launcher_profiles.json 失败: {e}"))?;
        }

        emit(
            on_progress,
            "loader",
            format!("正在无头安装 NeoForge {nf_version} 客户端运行时 (可能需要 30–90 秒)..."),
            0,
            1,
            74.0,
        );

        let max_attempts = 2u32;
        let mut last_error = String::new();
        for attempt in 1..=max_attempts {
            if attempt > 1 {
                emit(
                    on_progress,
                    "loader",
                    format!("NeoForge 安装器遇到网络抖动，正在第 {attempt} 次重试（已缓存库将跳过）..."),
                    0,
                    1,
                    75.0,
                );
            }
            let mut child = Command::new(java_executable)
                .arg("-Djava.awt.headless=true")
                .arg("-jar")
                .arg(&installer_jar)
                .arg("--installClient")
                .arg(runtime_dir)
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .map_err(|e| format!("启动 NeoForge 安装器失败 ({java_executable}): {e}"))?;

            let tail_lines: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
            let stdout = child.stdout.take();
            let stderr = child.stderr.take();

            let should_emit_line = |line: &str| -> bool {
                // Suppress thousands of noisy `.class` extraction lines to avoid flooding UI IPC.
                !line.ends_with(".class")
                    && (line.contains("Considering library")
                        || line.contains("Download")
                        || line.contains("Processor:")
                        || line.contains("Task:")
                        || line.contains("Applying:")
                        || line.contains("Injecting profile")
                        || line.contains("Successfully installed")
                        || line.contains("failed")
                        || line.contains("error")
                        || line.contains("Exception"))
            };

            std::thread::scope(|scope| {
                let t_out = Arc::clone(&tail_lines);
                let h_out = stdout.map(|out| {
                    scope.spawn(move || {
                        for line in BufReader::new(out).lines().map_while(Result::ok) {
                            let trimmed = line.trim().to_string();
                            if !trimmed.is_empty() {
                                if let Ok(mut buf) = t_out.lock() {
                                    buf.push(trimmed.clone());
                                    if buf.len() > 25 {
                                        buf.remove(0);
                                    }
                                }
                                if should_emit_line(&trimmed) {
                                    emit(
                                        on_progress,
                                        "loader",
                                        format!("NeoForge: {trimmed}"),
                                        0,
                                        1,
                                        78.0,
                                    );
                                }
                            }
                        }
                    })
                });
                let t_err = Arc::clone(&tail_lines);
                let h_err = stderr.map(|err| {
                    scope.spawn(move || {
                        for line in BufReader::new(err).lines().map_while(Result::ok) {
                            let trimmed = line.trim().to_string();
                            if !trimmed.is_empty() {
                                if let Ok(mut buf) = t_err.lock() {
                                    buf.push(trimmed.clone());
                                    if buf.len() > 25 {
                                        buf.remove(0);
                                    }
                                }
                                if should_emit_line(&trimmed) {
                                    emit(
                                        on_progress,
                                        "loader",
                                        format!("NeoForge: {trimmed}"),
                                        0,
                                        1,
                                        78.0,
                                    );
                                }
                            }
                        }
                    })
                });
                if let Some(h) = h_out {
                    let _ = h.join();
                }
                if let Some(h) = h_err {
                    let _ = h.join();
                }
            });

            let status = child
                .wait()
                .map_err(|e| format!("等待 NeoForge 安装器结束失败: {e}"))?;
            if status.success() && json_path.is_file() {
                last_error.clear();
                break;
            }
            let tail = tail_lines
                .lock()
                .map(|b| b.join("\n"))
                .unwrap_or_default();
            last_error = format!(
                "NeoForge {nf_version} 客户端安装失败 (exit {:?}):\n{tail}",
                status.code()
            );
        }
        if !last_error.is_empty() {
            return Err(last_error);
        }
    }

    let raw = fs::read_to_string(&json_path)
        .map_err(|e| format!("读取 NeoForge 配置失败 {}: {e}", json_path.display()))?;
    serde_json::from_str(&raw).map_err(|e| format!("解析 NeoForge 配置 JSON 失败: {e}"))
}

fn flatten_arguments(raw_args: &[serde_json::Value], skip_cp_pair: bool) -> Vec<String> {
    let mut out = Vec::new();
    let mut skip_next = false;
    for item in raw_args {
        if skip_next {
            skip_next = false;
            continue;
        }
        match item {
            serde_json::Value::String(s) => {
                if skip_cp_pair && s == "-cp" {
                    skip_next = true;
                    continue;
                }
                out.push(s.clone());
            }
            serde_json::Value::Object(map) => {
                let rules: Vec<Rule> = map
                    .get("rules")
                    .cloned()
                    .and_then(|v| serde_json::from_value(v).ok())
                    .unwrap_or_default();
                if !rules_allow_current_os(&rules) {
                    continue;
                }
                match map.get("value") {
                    Some(serde_json::Value::String(s)) => out.push(s.clone()),
                    Some(serde_json::Value::Array(arr)) => {
                        for v in arr {
                            if let Some(s) = v.as_str() {
                                out.push(s.to_string());
                            }
                        }
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }
    out
}

fn expand_loader_token(arg: &str, libraries_dir: &Path, version_id: &str) -> String {
    arg.replace("${library_directory}", &libraries_dir.to_string_lossy())
        .replace("${classpath_separator}", classpath_separator())
        .replace("${version_name}", version_id)
}

fn extract_module_path(loader_jvm_args: &[String]) -> Vec<String> {
    let sep = classpath_separator();
    let mut iter = loader_jvm_args.iter();
    while let Some(arg) = iter.next() {
        if arg == "-p" || arg == "--module-path" {
            if let Some(val) = iter.next() {
                return val
                    .split(sep)
                    .filter(|s| !s.is_empty())
                    .map(ToOwned::to_owned)
                    .collect();
            }
        }
    }
    Vec::new()
}

fn build_merged_classpath(
    loader: &str,
    vanilla: &VersionProfileJson,
    child: &VersionProfileJson,
    libraries_dir: &Path,
    vanilla_jar: &Path,
) -> Result<Vec<String>, String> {
    let mut order: Vec<String> = Vec::new();
    let mut resolved: HashMap<String, PathBuf> = HashMap::new();

    for lib in vanilla.libraries.iter().chain(child.libraries.iter()) {
        if !rules_allow_current_os(&lib.rules) {
            continue;
        }
        let rel = library_rel_path(lib)?;
        let full = libraries_dir.join(&rel);
        let key = maven_dedup_key(&lib.name);
        if !resolved.contains_key(&key) {
            order.push(key.clone());
        }
        resolved.insert(key, full);
    }

    let mut cp = Vec::new();
    for key in order {
        let path = &resolved[&key];
        if !path.is_file() {
            return Err(format!("运行时依赖库缺失: {}", path.display()));
        }
        cp.push(path.to_string_lossy().to_string());
    }

    // Fabric requires vanilla 1.21.1.jar on -cp; NeoForge/Hybrid BootstrapLauncher loads patched MC via libraryDirectory.
    if loader == "fabric" {
        if !vanilla_jar.is_file() {
            return Err(format!("Minecraft 客户端核心 JAR 缺失: {}", vanilla_jar.display()));
        }
        cp.push(vanilla_jar.to_string_lossy().to_string());
    }

    Ok(cp)
}

struct FinalizeRuntimeParams<'a> {
    loader: &'a str,
    mc_version: &'a str,
    runtime_dir: &'a Path,
    java_executable: &'a str,
    vanilla: &'a VersionProfileJson,
    vanilla_jar: &'a Path,
    child: &'a VersionProfileJson,
    authlib_jar: Option<String>,
    authlib_version: Option<String>,
    authlib_cached: bool,
    assets_total: usize,
    assets_downloaded: usize,
    libraries_downloaded: usize,
}

fn finalize_prepared_runtime(params: FinalizeRuntimeParams<'_>) -> Result<PreparedRuntime, String> {
    let FinalizeRuntimeParams {
        loader,
        mc_version,
        runtime_dir,
        java_executable,
        vanilla,
        vanilla_jar,
        child,
        authlib_jar,
        authlib_version,
        authlib_cached,
        assets_total,
        assets_downloaded,
        libraries_downloaded,
    } = params;
    let libraries_dir = runtime_dir.join("libraries");
    let assets_dir = runtime_dir.join("assets");
    let asset_index_id = vanilla
        .asset_index
        .as_ref()
        .map(|a| a.id.clone())
        .unwrap_or_else(|| "17".to_string());

    let classpath = build_merged_classpath(loader, vanilla, child, &libraries_dir, vanilla_jar)?;

    let vanilla_jvm_args = vanilla
        .arguments
        .as_ref()
        .map(|a| flatten_arguments(&a.jvm, true))
        .unwrap_or_default();

    let loader_jvm_args: Vec<String> = child
        .arguments
        .as_ref()
        .map(|a| flatten_arguments(&a.jvm, true))
        .unwrap_or_default()
        .into_iter()
        .map(|arg| expand_loader_token(&arg, &libraries_dir, &child.id))
        .collect();

    let loader_game_args = child
        .arguments
        .as_ref()
        .map(|a| flatten_arguments(&a.game, false))
        .unwrap_or_default();

    let module_path = extract_module_path(&loader_jvm_args);

    Ok(PreparedRuntime {
        loader: loader.to_string(),
        minecraft_version: mc_version.to_string(),
        version_id: child.id.clone(),
        main_class: child.main_class.clone(),
        java_executable: java_executable.to_string(),
        runtime_dir: runtime_dir.to_string_lossy().to_string(),
        libraries_dir: libraries_dir.to_string_lossy().to_string(),
        assets_dir: assets_dir.to_string_lossy().to_string(),
        asset_index_id,
        classpath,
        loader_jvm_args,
        vanilla_jvm_args,
        loader_game_args,
        module_path,
        authlib_injector_jar: authlib_jar,
        authlib_version,
        authlib_cached,
        assets_total,
        assets_downloaded,
        libraries_downloaded,
    })
}

pub fn prepare_runtime(
    opts: &RuntimePrepareOptions<'_>,
    on_progress: Option<&ProgressCb<'_>>,
) -> Result<PreparedRuntime, String> {
    let loader = normalize_loader(opts.loader);
    let runtime_dir = opts.runtime_dir;
    let libraries_dir = runtime_dir.join("libraries");

    for sub in ["versions", "libraries", "assets/indexes", "assets/objects", "installers"] {
        fs::create_dir_all(runtime_dir.join(sub))
            .map_err(|e| format!("创建运行时目录 {sub} 失败: {e}"))?;
    }

    let client = make_http_client(90)?;

    let (vanilla, vanilla_jar) =
        ensure_vanilla_profile(&client, runtime_dir, opts.minecraft_version, on_progress)?;

    let mut libs_downloaded = ensure_libraries(
        &client,
        &vanilla.libraries,
        &libraries_dir,
        "libraries",
        10.0,
        28.0,
        on_progress,
    )?;

    let (assets_total, assets_downloaded) = if let Some(ref ai) = vanilla.asset_index {
        ensure_assets(&client, runtime_dir, ai, opts.skip_assets, on_progress)?
    } else {
        (0, 0)
    };

    let child = if loader == "fabric" {
        let fb_ver = parse_fabric_version(opts.loader_version_hint);
        ensure_fabric_profile(&client, runtime_dir, opts.minecraft_version, &fb_ver, on_progress)?
    } else {
        let nf_ver = parse_neoforge_version(opts.loader_version_hint);
        ensure_neoforge_profile(&client, runtime_dir, &nf_ver, opts.java_executable, on_progress)?
    };

    libs_downloaded += ensure_libraries(
        &client,
        &child.libraries,
        &libraries_dir,
        "loader_libs",
        82.0,
        92.0,
        on_progress,
    )?;

    let mut authlib_jar = None;
    let mut authlib_version = None;
    let mut authlib_cached = false;
    if opts.ensure_authlib {
        emit(
            on_progress,
            "authlib",
            "正在校验/准备 Authlib-Injector...",
            0,
            1,
            94.0,
        );
        let msg_cb = |msg: &str| emit(on_progress, "authlib", msg, 0, 1, 95.0);
        match ensure_authlib_injector(runtime_dir, Some(&msg_cb)) {
            Ok(info) => {
                authlib_jar = Some(info.jar_path);
                authlib_version = Some(info.version);
                authlib_cached = info.cached;
            }
            Err(e) => {
                if opts.require_authlib {
                    return Err(e);
                }
                emit(
                    on_progress,
                    "authlib",
                    format!("警告: Authlib-Injector 暂不可用（离线模式继续）: {e}"),
                    1,
                    1,
                    96.0,
                );
            }
        }
    } else if let Some(cached) = crate::authlib::inspect_cached_authlib(runtime_dir) {
        authlib_jar = Some(cached.jar_path);
        authlib_version = Some(cached.version);
        authlib_cached = true;
    }

    let prepared = finalize_prepared_runtime(FinalizeRuntimeParams {
        loader,
        mc_version: opts.minecraft_version,
        runtime_dir,
        java_executable: opts.java_executable,
        vanilla: &vanilla,
        vanilla_jar: &vanilla_jar,
        child: &child,
        authlib_jar,
        authlib_version,
        authlib_cached,
        assets_total,
        assets_downloaded,
        libraries_downloaded: libs_downloaded,
    })?;

    emit(
        on_progress,
        "done",
        format!(
            "运行时准备完成: {} ({} cp / {} module-path)",
            prepared.version_id,
            prepared.classpath.len(),
            prepared.module_path.len()
        ),
        1,
        1,
        100.0,
    );
    Ok(prepared)
}

/// Fast offline loader that returns a `PreparedRuntime` when all JSONs and JARs already exist on disk.
pub fn load_prepared_runtime_if_ready(
    loader: &str,
    mc_version: &str,
    loader_version_hint: Option<&str>,
    runtime_dir: &Path,
    java_executable: &str,
) -> Option<PreparedRuntime> {
    let norm = normalize_loader(loader);
    let vanilla_dir = runtime_dir.join("versions").join(mc_version);
    let vanilla_json_path = vanilla_dir.join(format!("{mc_version}.json"));
    let vanilla_jar = vanilla_dir.join(format!("{mc_version}.jar"));
    if !vanilla_json_path.is_file() || !vanilla_jar.is_file() {
        return None;
    }
    let vanilla: VersionProfileJson =
        serde_json::from_str(&fs::read_to_string(&vanilla_json_path).ok()?).ok()?;

    let child_id = if norm == "fabric" {
        format!(
            "fabric-loader-{}-{}",
            parse_fabric_version(loader_version_hint),
            mc_version
        )
    } else {
        format!("neoforge-{}", parse_neoforge_version(loader_version_hint))
    };
    let child_json_path = runtime_dir
        .join("versions")
        .join(&child_id)
        .join(format!("{child_id}.json"));
    if !child_json_path.is_file() {
        return None;
    }
    let child: VersionProfileJson =
        serde_json::from_str(&fs::read_to_string(&child_json_path).ok()?).ok()?;

    let cached_authlib = crate::authlib::inspect_cached_authlib(runtime_dir);
    finalize_prepared_runtime(FinalizeRuntimeParams {
        loader: norm,
        mc_version,
        runtime_dir,
        java_executable,
        vanilla: &vanilla,
        vanilla_jar: &vanilla_jar,
        child: &child,
        authlib_jar: cached_authlib.as_ref().map(|a| a.jar_path.clone()),
        authlib_version: cached_authlib.as_ref().map(|a| a.version.clone()),
        authlib_cached: cached_authlib.is_some(),
        assets_total: 0,
        assets_downloaded: 0,
        libraries_downloaded: 0,
    })
    .ok()
}
