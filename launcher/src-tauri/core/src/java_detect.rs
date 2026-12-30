use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaCandidate {
    pub path: String,
    pub major_version: u32,
    pub version_string: String,
    pub vendor: String,
    pub source: String,
    pub is_recommended: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaDetectionReport {
    pub recommended: Option<JavaCandidate>,
    pub candidates: Vec<JavaCandidate>,
    pub custom_path: Option<String>,
    pub warning: Option<String>,
}

/// Parses `java -version` output into `(major_version, version_string, vendor)`.
pub fn parse_java_version_output(output: &str) -> Option<(u32, String, String)> {
    let mut version_string: Option<String> = None;
    let mut vendor_line: Option<String> = None;

    for raw_line in output.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if version_string.is_none() {
            if let Some(idx) = line.find("version \"") {
                let rest = &line[idx + "version \"".len()..];
                if let Some(end) = rest.find('"') {
                    version_string = Some(rest[..end].to_string());
                }
            }
        } else if vendor_line.is_none() {
            vendor_line = Some(line.to_string());
        }
    }

    let ver = version_string?;
    let major = parse_major_version(&ver)?;
    let vendor = infer_vendor(output, vendor_line.as_deref());
    Some((major, ver, vendor))
}

fn parse_major_version(ver: &str) -> Option<u32> {
    let trimmed = ver.trim();
    if trimmed.is_empty() {
        return None;
    }
    let parts: Vec<&str> = trimmed.split(['.', '-', '+', '_']).collect();
    let first: u32 = parts.first()?.parse().ok()?;
    if first == 1 {
        parts.get(1)?.parse().ok()
    } else {
        Some(first)
    }
}

fn infer_vendor(full_output: &str, runtime_line: Option<&str>) -> String {
    let lower = full_output.to_ascii_lowercase();
    if lower.contains("temurin") || lower.contains("adoptium") {
        "Eclipse Temurin".to_string()
    } else if lower.contains("corretto") {
        "Amazon Corretto".to_string()
    } else if lower.contains("zulu") || lower.contains("azul") {
        "Azul Zulu".to_string()
    } else if lower.contains("microsoft") {
        "Microsoft OpenJDK".to_string()
    } else if lower.contains("graalvm") {
        "GraalVM".to_string()
    } else if lower.contains("liberica") || lower.contains("bellsoft") {
        "BellSoft Liberica".to_string()
    } else if lower.contains("openjdk") {
        "OpenJDK".to_string()
    } else if lower.contains("java(tm)") || lower.contains("oracle") {
        "Oracle JDK".to_string()
    } else if let Some(line) = runtime_line {
        line.split('(').next().unwrap_or(line).trim().to_string()
    } else {
        "Java".to_string()
    }
}

pub fn probe_java_binary(path: &Path, source: &str) -> Option<JavaCandidate> {
    if !path.is_file() {
        return None;
    }
    let output = Command::new(path).arg("-version").output().ok()?;
    if !output.status.success() {
        return None;
    }
    // `java -version` prints to stderr on virtually all JDKs; include stdout as fallback.
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stderr),
        String::from_utf8_lossy(&output.stdout)
    );
    let (major_version, version_string, vendor) = parse_java_version_output(&combined)?;
    Some(JavaCandidate {
        path: path.to_string_lossy().to_string(),
        major_version,
        version_string,
        vendor,
        source: source.to_string(),
        is_recommended: major_version == 21,
    })
}

fn java_bin_name() -> &'static str {
    if cfg!(windows) {
        "java.exe"
    } else {
        "java"
    }
}

fn collect_subdir_java_bins(parent: &Path, nested_suffix: &[&str], source: &str, out: &mut Vec<(PathBuf, String)>) {
    let Ok(entries) = fs::read_dir(parent) else {
        return;
    };
    for entry in entries.flatten() {
        let mut p = entry.path();
        if !p.is_dir() {
            continue;
        }
        for seg in nested_suffix {
            p.push(seg);
        }
        p.push(java_bin_name());
        if p.is_file() {
            out.push((p, source.to_string()));
        }
    }
}

fn collect_candidate_paths(custom_path: Option<&str>) -> Vec<(PathBuf, String)> {
    let mut out = Vec::new();
    let bin = java_bin_name();

    if let Some(custom) = custom_path.map(str::trim).filter(|s| !s.is_empty()) {
        out.push((PathBuf::from(custom), "custom".to_string()));
    }

    for env_key in ["JAVA21_HOME", "JAVA_HOME"] {
        if let Ok(val) = std::env::var(env_key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                out.push((PathBuf::from(trimmed).join("bin").join(bin), env_key.to_string()));
            }
        }
    }

    if let Some(home) = dirs::home_dir() {
        collect_subdir_java_bins(&home.join(".gradle").join("jdks"), &["bin"], "gradle-jdk", &mut out);
        collect_subdir_java_bins(&home.join(".jdks"), &["bin"], "user-jdk", &mut out);
        collect_subdir_java_bins(
            &home.join(".sdkman").join("candidates").join("java"),
            &["bin"],
            "sdkman",
            &mut out,
        );
        collect_subdir_java_bins(
            &home.join(".local").join("share").join("mise").join("installs").join("java"),
            &["bin"],
            "mise",
            &mut out,
        );
        collect_subdir_java_bins(
            &home.join(".asdf").join("installs").join("java"),
            &["bin"],
            "asdf",
            &mut out,
        );
        collect_subdir_java_bins(
            &home.join(".voxelhaven").join("runtime").join("java"),
            &["bin"],
            "voxelhaven-runtime",
            &mut out,
        );
        collect_subdir_java_bins(
            &home.join(".voxelhaven").join("runtime").join("java"),
            &["Contents", "Home", "bin"],
            "voxelhaven-runtime",
            &mut out,
        );
        if cfg!(target_os = "macos") {
            collect_subdir_java_bins(
                &home.join("Library").join("Java").join("JavaVirtualMachines"),
                &["Contents", "Home", "bin"],
                "macos-user-jvm",
                &mut out,
            );
        }
    }

    if cfg!(target_os = "linux") {
        collect_subdir_java_bins(Path::new("/usr/lib/jvm"), &["bin"], "system-jvm", &mut out);
        collect_subdir_java_bins(Path::new("/usr/lib64/jvm"), &["bin"], "system-jvm", &mut out);
        collect_subdir_java_bins(Path::new("/opt"), &["bin"], "opt-jvm", &mut out);
    } else if cfg!(target_os = "macos") {
        collect_subdir_java_bins(
            Path::new("/Library/Java/JavaVirtualMachines"),
            &["Contents", "Home", "bin"],
            "macos-jvm",
            &mut out,
        );
    } else if cfg!(windows) {
        for base in [
            r"C:\Program Files\Eclipse Adoptium",
            r"C:\Program Files\Java",
            r"C:\Program Files\Microsoft",
            r"C:\Program Files\Zulu",
            r"C:\Program Files\BellSoft",
            r"C:\Program Files\Amazon Corretto",
        ] {
            collect_subdir_java_bins(Path::new(base), &["bin"], "windows-jvm", &mut out);
        }
    }

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let cand = dir.join(bin);
            if cand.is_file() {
                out.push((cand, "PATH".to_string()));
            }
        }
    }

    out
}

fn vendor_rank(vendor: &str) -> u8 {
    let lower = vendor.to_ascii_lowercase();
    if lower.contains("temurin") || lower.contains("adoptium") {
        0
    } else if lower.contains("openjdk") || lower.contains("microsoft") || lower.contains("corretto") {
        1
    } else {
        2
    }
}

pub fn detect_java_runtimes(custom_path: Option<&str>) -> JavaDetectionReport {
    let clean_custom = custom_path
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    let mut seen = HashSet::new();
    let mut candidates = Vec::new();
    let mut custom_valid = false;
    let mut custom_major = 0u32;

    for (path, source) in collect_candidate_paths(clean_custom.as_deref()) {
        let canonical = fs::canonicalize(&path)
            .unwrap_or_else(|_| path.clone())
            .to_string_lossy()
            .to_string();
        if !seen.insert(canonical.clone()) {
            // If this is the user's explicit custom path matching an already-seen JDK, remember it.
            if source == "custom" {
                if let Some(existing) = candidates.iter_mut().find(|c: &&mut JavaCandidate| {
                    fs::canonicalize(&c.path)
                        .unwrap_or_else(|_| PathBuf::from(&c.path))
                        .to_string_lossy()
                        == canonical
                }) {
                    existing.source = "custom".to_string();
                    custom_valid = true;
                    custom_major = existing.major_version;
                }
            }
            continue;
        }
        if let Some(cand) = probe_java_binary(&path, &source) {
            if source == "custom" {
                custom_valid = true;
                custom_major = cand.major_version;
            }
            candidates.push(cand);
        }
    }

    candidates.sort_by(|a, b| {
        let a_custom_ok = a.source == "custom" && a.major_version >= 21;
        let b_custom_ok = b.source == "custom" && b.major_version >= 21;
        if a_custom_ok != b_custom_ok {
            return b_custom_ok.cmp(&a_custom_ok);
        }
        let a_vh_21 = a.source == "voxelhaven-runtime" && a.major_version == 21;
        let b_vh_21 = b.source == "voxelhaven-runtime" && b.major_version == 21;
        if a_vh_21 != b_vh_21 {
            return b_vh_21.cmp(&a_vh_21);
        }
        let tier = |m: u32| -> (u8, u32) {
            if m == 21 {
                (0, 0)
            } else if m > 21 {
                (1, m - 21)
            } else {
                (2, 21 - m)
            }
        };
        tier(a.major_version)
            .cmp(&tier(b.major_version))
            .then_with(|| vendor_rank(&a.vendor).cmp(&vendor_rank(&b.vendor)))
            .then_with(|| a.path.cmp(&b.path))
    });

    let recommended = candidates
        .iter()
        .find(|c| c.major_version >= 21)
        .cloned();

    let mut warning = None;
    if let Some(ref custom) = clean_custom {
        if !custom_valid {
            warning = Some(format!("自定义 Java 路径不可用或无法执行: {custom}，已回退到自动探测"));
        } else if custom_major < 21 {
            warning = Some(format!(
                "自定义 Java 版本过低 (Java {custom_major})，Minecraft 1.21.1 至少需要 Java 21"
            ));
        } else if custom_major > 21 {
            warning = Some(format!(
                "当前选中 Java {custom_major}（推荐 Java 21，高版本可能导致 NeoForge/Mixin 兼容问题）"
            ));
        }
    }

    if warning.is_none() {
        match &recommended {
            None => {
                warning = Some(
                    "未检测到 Java 21+ 运行时，请安装 Eclipse Temurin 21 或 OpenJDK 21 后重试".to_string(),
                );
            }
            Some(rec) if rec.major_version > 21 => {
                warning = Some(format!(
                    "未找到 Java 21，当前回退使用 Java {}（建议安装 Java 21 以避免 NeoForge/Mixin 异常）",
                    rec.major_version
                ));
            }
            _ => {}
        }
    }

    JavaDetectionReport {
        recommended,
        candidates,
        custom_path: clean_custom,
        warning,
    }
}

pub fn resolve_java_executable(custom_path: Option<&str>) -> Result<JavaCandidate, String> {
    let report = detect_java_runtimes(custom_path);
    report.recommended.ok_or_else(|| {
        report.warning.unwrap_or_else(|| {
            "未检测到可用的 Java 21+ 运行时，请安装 Eclipse Temurin 21 或 OpenJDK 21".to_string()
        })
    })
}
