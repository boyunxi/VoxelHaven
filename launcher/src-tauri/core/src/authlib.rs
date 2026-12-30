use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::manifest_sync::sha256_bytes;

const FALLBACK_VERSION: &str = "1.2.8";
const FALLBACK_SHA256: &str = "9c7f4343e6c82034958ffb48c14a2cb0c85928be7283103ce17da00c6d5a7b10";
const FALLBACK_URLS: &[&str] = &[
    "https://bmclapi2.bangbang93.com/mirrors/authlib-injector/artifact/56/authlib-injector-1.2.8.jar",
    "https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.8/authlib-injector-1.2.8.jar",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthlibCacheInfo {
    pub jar_path: String,
    pub version: String,
    pub sha256: String,
    pub source_url: String,
    pub cached: bool,
}

#[derive(Debug, Deserialize)]
struct BmclOrOfficialArtifact {
    version: String,
    download_url: String,
    checksums: Option<ArtifactChecksums>,
}

#[derive(Debug, Deserialize)]
struct ArtifactChecksums {
    sha256: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    assets: Vec<GithubAsset>,
}

#[derive(Debug, Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
    digest: Option<String>,
}

struct CandidateArtifact {
    version: String,
    url: String,
    sha256: Option<String>,
}

pub fn authlib_jar_path(runtime_dir: &Path) -> PathBuf {
    runtime_dir.join("authlib-injector").join("authlib-injector.jar")
}

fn authlib_meta_path(runtime_dir: &Path) -> PathBuf {
    runtime_dir
        .join("authlib-injector")
        .join("authlib-injector.meta.json")
}

fn has_zip_magic(bytes: &[u8]) -> bool {
    bytes.len() >= 4 && bytes[0..4] == [b'P', b'K', 0x03, 0x04]
}

fn has_zip_magic_file(path: &Path) -> bool {
    use std::io::Read;
    let Ok(mut f) = fs::File::open(path) else {
        return false;
    };
    let mut header = [0u8; 4];
    f.read_exact(&mut header).is_ok() && header == [b'P', b'K', 0x03, 0x04]
}

pub fn inspect_cached_authlib(runtime_dir: &Path) -> Option<AuthlibCacheInfo> {
    let jar_path = authlib_jar_path(runtime_dir);
    if !jar_path.is_file() || !has_zip_magic_file(&jar_path) {
        return None;
    }
    let bytes = fs::read(&jar_path).ok()?;
    let actual_sha = sha256_bytes(&bytes);
    let meta_path = authlib_meta_path(runtime_dir);
    if let Ok(meta_text) = fs::read_to_string(&meta_path) {
        if let Ok(meta) = serde_json::from_str::<AuthlibCacheInfo>(&meta_text) {
            if !meta.sha256.is_empty() && !actual_sha.eq_ignore_ascii_case(&meta.sha256) {
                return None;
            }
            return Some(AuthlibCacheInfo {
                jar_path: jar_path.to_string_lossy().to_string(),
                version: meta.version,
                sha256: actual_sha,
                source_url: meta.source_url,
                cached: true,
            });
        }
    }
    Some(AuthlibCacheInfo {
        jar_path: jar_path.to_string_lossy().to_string(),
        version: "unknown".to_string(),
        sha256: actual_sha,
        source_url: "local".to_string(),
        cached: true,
    })
}

fn collect_mirror_candidates(client: &Client) -> Vec<CandidateArtifact> {
    let mut candidates = Vec::new();

    // 1. BMCLAPI mirror (fast & verified reachable)
    if let Ok(resp) = client
        .get("https://bmclapi2.bangbang93.com/mirrors/authlib-injector/artifact/latest.json")
        .send()
    {
        if resp.status().is_success() {
            if let Ok(art) = resp.json::<BmclOrOfficialArtifact>() {
                candidates.push(CandidateArtifact {
                    version: art.version,
                    url: art.download_url,
                    sha256: art.checksums.and_then(|c| c.sha256),
                });
            }
        }
    }

    // 2. GitHub Releases API
    if let Ok(resp) = client
        .get("https://api.github.com/repos/yushijinhun/authlib-injector/releases/latest")
        .send()
    {
        if resp.status().is_success() {
            if let Ok(rel) = resp.json::<GithubRelease>() {
                if let Some(asset) = rel
                    .assets
                    .into_iter()
                    .find(|a| a.name.starts_with("authlib-injector-") && a.name.ends_with(".jar"))
                {
                    let sha256 = asset
                        .digest
                        .as_deref()
                        .and_then(|d| d.strip_prefix("sha256:"))
                        .map(ToOwned::to_owned);
                    let version = rel.tag_name.trim_start_matches('v').to_string();
                    candidates.push(CandidateArtifact {
                        version,
                        url: asset.browser_download_url,
                        sha256,
                    });
                }
            }
        }
    }

    // 3. Official metadata (may time out in some networks; short timeout already applied)
    if let Ok(resp) = client
        .get("https://authlib-injector.yushi.moe/artifact/latest.json")
        .send()
    {
        if resp.status().is_success() {
            if let Ok(art) = resp.json::<BmclOrOfficialArtifact>() {
                candidates.push(CandidateArtifact {
                    version: art.version,
                    url: art.download_url,
                    sha256: art.checksums.and_then(|c| c.sha256),
                });
            }
        }
    }

    // 4. Pinned fallback v1.2.8 (BMCLAPI direct -> GitHub direct)
    for url in FALLBACK_URLS {
        candidates.push(CandidateArtifact {
            version: FALLBACK_VERSION.to_string(),
            url: (*url).to_string(),
            sha256: Some(FALLBACK_SHA256.to_string()),
        });
    }

    candidates
}

pub fn ensure_authlib_injector(
    runtime_dir: &Path,
    on_progress: Option<&dyn Fn(&str)>,
) -> Result<AuthlibCacheInfo, String> {
    if let Some(cached) = inspect_cached_authlib(runtime_dir) {
        if let Some(cb) = on_progress {
            cb(&format!("已复用 Authlib-Injector 缓存 (v{})", cached.version));
        }
        return Ok(cached);
    }

    let dir = runtime_dir.join("authlib-injector");
    fs::create_dir_all(&dir).map_err(|e| format!("创建 authlib-injector 缓存目录失败: {e}"))?;

    if let Some(cb) = on_progress {
        cb("正在从多镜像源获取 Authlib-Injector 最新版本...");
    }

    let meta_client = Client::builder()
        .timeout(Duration::from_secs(8))
        .user_agent("VoxelHaven-Launcher/1.0")
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))?;

    let download_client = Client::builder()
        .timeout(Duration::from_secs(45))
        .user_agent("VoxelHaven-Launcher/1.0")
        .build()
        .map_err(|e| format!("初始化下载客户端失败: {e}"))?;

    let candidates = collect_mirror_candidates(&meta_client);
    let jar_path = authlib_jar_path(runtime_dir);
    let tmp_path = dir.join("authlib-injector.jar.tmp");
    let mut errors = Vec::new();

    for cand in candidates {
        if let Some(cb) = on_progress {
            cb(&format!("正在下载 Authlib-Injector v{} ({})...", cand.version, cand.url));
        }
        let resp = match download_client.get(&cand.url).send() {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                errors.push(format!("{} -> HTTP {}", cand.url, r.status()));
                continue;
            }
            Err(e) => {
                errors.push(format!("{} -> {e}", cand.url));
                continue;
            }
        };
        let bytes = match resp.bytes() {
            Ok(b) => b,
            Err(e) => {
                errors.push(format!("{} -> 读取失败: {e}", cand.url));
                continue;
            }
        };
        if !has_zip_magic(&bytes) {
            errors.push(format!("{} -> 非有效 JAR 文件", cand.url));
            continue;
        }
        let actual_sha = sha256_bytes(&bytes);
        if let Some(expected) = &cand.sha256 {
            if !actual_sha.eq_ignore_ascii_case(expected) {
                errors.push(format!(
                    "{} -> SHA-256 不匹配 (期望 {expected}, 实际 {actual_sha})",
                    cand.url
                ));
                continue;
            }
        }
        fs::write(&tmp_path, &bytes)
            .map_err(|e| format!("写入临时文件 {} 失败: {e}", tmp_path.display()))?;
        crate::state::replace_file_safely(&tmp_path, &jar_path)
            .map_err(|e| format!("落盘 authlib-injector.jar 失败: {e}"))?;

        let info = AuthlibCacheInfo {
            jar_path: jar_path.to_string_lossy().to_string(),
            version: cand.version,
            sha256: actual_sha,
            source_url: cand.url,
            cached: false,
        };
        if let Ok(json) = serde_json::to_string_pretty(&info) {
            let _ = fs::write(authlib_meta_path(runtime_dir), json);
        }
        if let Some(cb) = on_progress {
            cb(&format!("Authlib-Injector v{} 下载并校验完成", info.version));
        }
        return Ok(info);
    }

    let _ = fs::remove_file(&tmp_path);
    Err(format!(
        "所有 Authlib-Injector 镜像源均下载失败: {}",
        errors.join(" | ")
    ))
}
