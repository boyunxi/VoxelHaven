#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
echo "==> [1/3] 构建 Fabric + NeoForge + Fabric Probe 双核模组 (1.21.1)..."
(cd "$ROOT/mods" && ./gradlew :common:compileJava :fabric:build :fabric-probe:build :neoforge:build --no-daemon)

echo "==> [2/3] 构建 Web 管理后台与外置登录/皮肤站..."
(cd "$ROOT/web-panel/server" && npm install --no-audit --no-fund && npm run build)
(cd "$ROOT/web-panel/client" && npm install --no-audit --no-fund && npm run build)

echo "==> [3/3] 构建 Tauri v2 启动器前端与纯 Rust 核心引擎..."
(cd "$ROOT/launcher" && npm install --no-audit --no-fund && npm run build)
cargo test --manifest-path "$ROOT/launcher/src-tauri/Cargo.toml" -p voxelhaven-launcher-core
cargo build --manifest-path "$ROOT/launcher/src-tauri/Cargo.toml" -p voxelhaven-launcher-core --bin vh-launcher-cli

echo "✅ VoxelHaven 全栈构建完成！（如需打包原生 Tauri 桌面安装包，请确保系统已安装 webkit2gtk-4.1 后在 launcher/ 下执行 npm run tauri build）"
