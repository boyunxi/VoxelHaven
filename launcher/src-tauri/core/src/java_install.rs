use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use crate::java_detect::{probe_java_binary, JavaCandidate};
use crate::runtime::{BootstrapProgress, ProgressCb};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaInstallResult {
    pub candidate: JavaCandidate,
    pub install_dir: String,
    pub version: String,
    pub already_installed: bool,
}

#[derive(Debug, Clone)]
struct AdoptiumAsset {
    link: String,
    checksum: String,
    name: String,
    size: u64,
    semver: String,
}

/// Maps Rust `std::env::consts::{OS, ARCH}` values to Adoptium API v3 query parameters.
pub fn map_target_to_adoptium(os: &str, arch: &str) -> Result<(&'static str, &'static str), String> {
    let adoptium_os = match os {
        "linux" => "linux",
        "macos" => "mac",
        "windows" => "windows",
        other => return Err(format!("暂不支持自动安装 Java 21 的操作系统: {other}")),
    };
    let adoptium_arch = match arch {
        "x86_64" => "x64",
        "aarch64" => "aarch64",
        other => return Err(format!("暂不支持自动安装 Java 21 的 CPU 架构: {other}")),
    };
    Ok((adoptium_os, adoptium_arch))
}

pub fn adoptium_os_arch() -> Result<(&'static str, &'static str), String> {
    map_target_to_adoptium(std::env::consts::OS, std::env::consts::ARCH)
}

fn java_bin_name() -> &'static str {
    if cfg!(windows) {
        "java.exe"
    } else {
        "java"
    }
}

fn is_valid_sha256_hex(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn sanitize_semver_dir(semver: &str) -> String {
    let out: String = semver
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if out.is_empty() {
        "latest".to_string()
    } else {
        out
    }
}

fn emit(progress: Option<&ProgressCb>, message: impl Into<String>, current: u64, total: u64, percent: f32) {
    if let Some(cb) = progress {
        cb(BootstrapProgress {
            stage: "java-install".to_string(),
            message: message.into(),
            current,
            total,
            percent,
        });
    }
}

fn find_existing_java21(java_root: &Path) -> Option<JavaInstallResult> {
    let Ok(entries) = fs::read_dir(java_root) else {
        return None;
    };
    let mut subdirs: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_dir()
                && p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| !n.starts_with('.'))
        })
        .collect();
    subdirs.sort();

    let bin_name = java_bin_name();
    for subdir in subdirs {
        let candidates = [
            subdir.join("bin").join(bin_name),
            subdir.join("Contents").join("Home").join("bin").join(bin_name),
        ];
        for bin in candidates {
            if let Some(cand) = probe_java_binary(&bin, "voxelhaven-runtime") {
                if cand.major_version == 21 {
                    let version = cand.version_string.clone();
                    return Some(JavaInstallResult {
                        candidate: cand,
                        install_dir: subdir.to_string_lossy().to_string(),
                        version,
                        already_installed: true,
                    });
                }
            }
        }
    }
    None
}

fn parse_adoptium_asset(payload: &serde_json::Value) -> Result<AdoptiumAsset, String> {
    let arr = payload
        .as_array()
        .ok_or_else(|| "Adoptium API 响应格式异常：期望资产数组".to_string())?;
    let first = arr
        .first()
        .ok_or_else(|| "Adoptium API 未返回可用的 Temurin 21 JRE 资产".to_string())?;

    let pkg = first
        .pointer("/binary/package")
        .ok_or_else(|| "Adoptium API 响应缺少 binary.package 字段".to_string())?;

    let link = pkg
        .get("link")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Adoptium API 响应缺少 binary.package.link 字段".to_string())?
        .to_string();

    let checksum = pkg
        .get("checksum")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_ascii_lowercase())
        .ok_or_else(|| "Adoptium API 响应缺少 binary.package.checksum 字段".to_string())?;

    if !is_valid_sha256_hex(&checksum) {
        return Err(format!("Adoptium API 返回的 SHA-256 校验值格式非法: {checksum}"));
    }

    let name = pkg
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("temurin-21-jre")
        .to_string();

    let size = pkg.get("size").and_then(|v| v.as_u64()).unwrap_or(0);

    let semver = first
        .pointer("/version/semver")
        .and_then(|v| v.as_str())
        .or_else(|| first.pointer("/version_data/semver").and_then(|v| v.as_str()))
        .or_else(|| first.get("release_name").and_then(|v| v.as_str()))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Adoptium API 响应缺少 version.semver 字段".to_string())?
        .to_string();

    Ok(AdoptiumAsset {
        link,
        checksum,
        name,
        size,
        semver,
    })
}

fn find_java_bin_in_dir(dir: &Path, depth: u8) -> Option<(PathBuf, JavaCandidate)> {
    if depth > 6 {
        return None;
    }
    let bin_name = java_bin_name();
    let entries = fs::read_dir(dir).ok()?;
    let mut subdirs = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            if path.file_name().and_then(|n| n.to_str()) == Some("bin") {
                let candidate_bin = path.join(bin_name);
                if let Some(cand) = probe_java_binary(&candidate_bin, "voxelhaven-runtime") {
                    if cand.major_version == 21 {
                        return Some((candidate_bin, cand));
                    }
                }
            }
            subdirs.push(path);
        }
    }

    subdirs.sort();
    for sub in subdirs {
        if let Some(found) = find_java_bin_in_dir(&sub, depth + 1) {
            return Some(found);
        }
    }
    None
}

fn resolve_jre_root_from_bin(staging_dir: &Path, java_bin: &Path) -> Result<PathBuf, String> {
    let bin_dir = java_bin
        .parent()
        .ok_or_else(|| format!("无法确定 Java 二进制父目录: {}", java_bin.display()))?;
    let home_dir = bin_dir
        .parent()
        .ok_or_else(|| format!("无法确定 Java Home 目录: {}", bin_dir.display()))?;

    // macOS bundle layout: <root>/Contents/Home/bin/java
    if home_dir.file_name().and_then(|n| n.to_str()) == Some("Home") {
        if let Some(contents_dir) = home_dir.parent() {
            if contents_dir.file_name().and_then(|n| n.to_str()) == Some("Contents") {
                if let Some(bundle_root) = contents_dir.parent() {
                    if bundle_root.starts_with(staging_dir) && bundle_root != staging_dir {
                        return Ok(bundle_root.to_path_buf());
                    }
                }
            }
        }
    }

    if home_dir.starts_with(staging_dir) && home_dir != staging_dir {
        Ok(home_dir.to_path_buf())
    } else {
        Ok(staging_dir.to_path_buf())
    }
}

fn extract_archive(archive: &Path, staging_dir: &Path) -> Result<(), String> {
    #[cfg(not(windows))]
    {
        let status = Command::new("tar")
            .arg("-xzf")
            .arg(archive)
            .arg("-C")
            .arg(staging_dir)
            .status()
            .map_err(|e| format!("调用 tar 解压失败: {e}"))?;
        if !status.success() {
            return Err(format!("tar 解压失败 (exit {:?})", status.code()));
        }
        Ok(())
    }

    #[cfg(windows)]
    {
        let tar_res = Command::new("tar")
            .arg("-xf")
            .arg(archive)
            .arg("-C")
            .arg(staging_dir)
            .status();
        if let Ok(status) = tar_res {
            if status.success() {
                return Ok(());
            }
        }

        let archive_esc = archive.to_string_lossy().replace('\'', "''");
        let dest_esc = staging_dir.to_string_lossy().replace('\'', "''");
        let ps_cmd = format!(
            "Expand-Archive -Path '{archive_esc}' -DestinationPath '{dest_esc}' -Force"
        );
        let status = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps_cmd])
            .status()
            .map_err(|e| format!("调用 tar 与 PowerShell 解压均失败: {e}"))?;
        if !status.success() {
            return Err(format!(
                "PowerShell Expand-Archive 解压失败 (exit {:?})",
                status.code()
            ));
        }
        Ok(())
    }
}

fn move_dir_into_place(src_dir: &Path, dest_dir: &Path, backup_dir: &Path) -> Result<(), String> {
    if backup_dir.exists() {
        let _ = fs::remove_dir_all(backup_dir);
    }
    let had_existing = dest_dir.exists();
    if had_existing {
        fs::rename(dest_dir, backup_dir)
            .map_err(|e| format!("备份旧 Java 目录失败 {}: {e}", dest_dir.display()))?;
    }
    match fs::rename(src_dir, dest_dir) {
        Ok(()) => {
            if had_existing {
                let _ = fs::remove_dir_all(backup_dir);
            }
            Ok(())
        }
        Err(e) => {
            if had_existing {
                let _ = fs::rename(backup_dir, dest_dir);
            }
            Err(format!("移入便携版 Java 目录失败 {}: {e}", dest_dir.display()))
        }
    }
}

/// Ensures a portable Eclipse Temurin 21 JRE is installed under `runtime_dir/java`.
pub fn install_portable_java21(
    runtime_dir: &Path,
    progress: Option<&ProgressCb>,
) -> Result<JavaInstallResult, String> {
    let java_root = runtime_dir.join("java");
    fs::create_dir_all(&java_root)
        .map_err(|e| format!("创建 Java 运行时目录失败 {}: {e}", java_root.display()))?;

    if let Some(existing) = find_existing_java21(&java_root) {
        emit(
            progress,
            format!("已检测到便携版 Temurin Java {}", existing.version),
            1,
            1,
            100.0,
        );
        return Ok(existing);
    }

    let (os, arch) = adoptium_os_arch()?;
    let api_url = format!(
        "https://api.adoptium.net/v3/assets/latest/21/hotspot?image_type=jre&os={os}&architecture={arch}&vendor=eclipse"
    );

    emit(
        progress,
        format!("正在查询 Eclipse Temurin 21 JRE ({os}/{arch})..."),
        0,
        1,
        5.0,
    );

    let client = Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;

    let api_resp = client
        .get(&api_url)
        .send()
        .map_err(|e| format!("请求 Adoptium API 失败 ({api_url}): {e}"))?;
    if !api_resp.status().is_success() {
        return Err(format!("Adoptium API 返回错误: HTTP {}", api_resp.status()));
    }
    let payload: serde_json::Value = api_resp
        .json()
        .map_err(|e| format!("解析 Adoptium API JSON 失败: {e}"))?;
    let asset = parse_adoptium_asset(&payload)?;

    let pid = std::process::id();
    let tmp_archive = java_root.join(format!(".temurin-21-{pid}.tmp"));
    let staging_dir = java_root.join(format!(".staging-{pid}"));
    let backup_dir = java_root.join(format!(".temurin-21-bak-{pid}"));

    let cleanup = || {
        let _ = fs::remove_file(&tmp_archive);
        let _ = fs::remove_dir_all(&staging_dir);
    };

    let install_result: Result<JavaInstallResult, String> = (|| {
        emit(
            progress,
            format!("正在下载 {} (Temurin {})...", asset.name, asset.semver),
            0,
            asset.size,
            10.0,
        );

        let mut resp = client
            .get(&asset.link)
            .send()
            .map_err(|e| format!("下载 Temurin 21 失败 ({}): {e}", asset.link))?;
        if !resp.status().is_success() {
            return Err(format!("下载 Temurin 21 失败: HTTP {}", resp.status()));
        }

        let total_bytes = resp
            .content_length()
            .or(if asset.size > 0 { Some(asset.size) } else { None })
            .unwrap_or(0);

        let out_file = File::create(&tmp_archive)
            .map_err(|e| format!("创建临时下载文件失败 {}: {e}", tmp_archive.display()))?;
        let mut writer = BufWriter::new(out_file);
        let mut hasher = Sha256::new();
        let mut buf = [0u8; 64 * 1024];
        let mut downloaded: u64 = 0;
        let mut last_report = Instant::now();

        loop {
            let n = resp
                .read(&mut buf)
                .map_err(|e| format!("读取 Temurin 21 下载流失败: {e}"))?;
            if n == 0 {
                break;
            }
            writer
                .write_all(&buf[..n])
                .map_err(|e| format!("写入临时文件失败: {e}"))?;
            hasher.update(&buf[..n]);
            downloaded += n as u64;

            if last_report.elapsed() >= Duration::from_millis(120) {
                let pct = if total_bytes > 0 {
                    10.0 + (downloaded as f32 / total_bytes as f32) * 70.0
                } else {
                    45.0
                };
                let mb_done = downloaded as f64 / (1024.0 * 1024.0);
                let msg = if total_bytes > 0 {
                    let mb_total = total_bytes as f64 / (1024.0 * 1024.0);
                    format!("正在下载 Temurin 21 JRE: {mb_done:.1} / {mb_total:.1} MB")
                } else {
                    format!("正在下载 Temurin 21 JRE: {mb_done:.1} MB")
                };
                emit(progress, msg, downloaded, total_bytes, pct.min(80.0));
                last_report = Instant::now();
            }
        }
        writer
            .flush()
            .map_err(|e| format!("刷新临时下载文件失败: {e}"))?;
        drop(writer);

        emit(progress, "正在校验 Temurin 21 SHA-256...", downloaded, total_bytes, 82.0);
        let got_checksum = hex::encode(hasher.finalize());
        if !got_checksum.eq_ignore_ascii_case(&asset.checksum) {
            return Err(format!(
                "Temurin 21 SHA-256 校验失败！期望 {}，实际 {}",
                asset.checksum, got_checksum
            ));
        }

        if staging_dir.exists() {
            let _ = fs::remove_dir_all(&staging_dir);
        }
        fs::create_dir_all(&staging_dir)
            .map_err(|e| format!("创建解压暂存目录失败 {}: {e}", staging_dir.display()))?;

        emit(progress, "正在解压 Temurin 21 JRE...", downloaded, total_bytes, 88.0);
        extract_archive(&tmp_archive, &staging_dir)?;

        emit(progress, "正在验证解压后的 Java 21 运行时...", 0, 1, 94.0);
        let (found_bin, _staging_cand) = find_java_bin_in_dir(&staging_dir, 0)
            .ok_or_else(|| "解压完成但在暂存目录中未找到可用的 Java 21 可执行文件".to_string())?;
        let jre_root = resolve_jre_root_from_bin(&staging_dir, &found_bin)?;

        let target_dir = java_root.join(format!("temurin-21-{}", sanitize_semver_dir(&asset.semver)));
        move_dir_into_place(&jre_root, &target_dir, &backup_dir)?;

        let bin_name = java_bin_name();
        let final_bin_candidates = [
            target_dir.join("bin").join(bin_name),
            target_dir.join("Contents").join("Home").join("bin").join(bin_name),
        ];
        let final_cand = final_bin_candidates
            .iter()
            .find_map(|p| probe_java_binary(p, "voxelhaven-runtime"))
            .filter(|c| c.major_version == 21)
            .ok_or_else(|| format!("安装完成但无法验证目标 Java 21: {}", target_dir.display()))?;

        let version = final_cand.version_string.clone();
        emit(
            progress,
            format!("便携版 Eclipse Temurin {version} 安装完成"),
            1,
            1,
            100.0,
        );

        Ok(JavaInstallResult {
            candidate: final_cand,
            install_dir: target_dir.to_string_lossy().to_string(),
            version,
            already_installed: false,
        })
    })();

    cleanup();
    install_result
}
