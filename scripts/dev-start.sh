#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
echo "==> 启动 VoxelHaven Web 管理后台 (http://127.0.0.1:3800)..."
echo "==> 提示：Tauri v2 桌面启动器请在另一终端运行: cd $ROOT/launcher && npm run tauri dev"
exec node "$ROOT/web-panel/server/dist/index.js"
